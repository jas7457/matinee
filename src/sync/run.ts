/**
 * Resumable, time-boxed sync pipeline. Each call to runSync() does as much as the
 * budget allows and stores a cursor in sync_state; call again to continue.
 *
 * Cycle: meta (genres/services) → discover candidates → per-movie details → ratings → done.
 */
import { and, desc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { availability, genres, movieGenres, movies, providers, ratings, services, syncState, titleCountry } from "../db/schema";
import { fetchBatch, itemTmdbId, MdbListRateLimitError, mdbState, parseRatings } from "../lib/mdblist";
import { todayUS } from "../lib/format";
import { soonCondCountry } from "../lib/soon-sql";
import { pickTrailerKey } from "../lib/trailer";
import { fetchLogoColor, fetchPosterPalette } from "../lib/poster-color";
import { BRAND_COLORS, mapProvider, primaryProviderId } from "../lib/services";
import * as tmdb from "../lib/tmdb";
import { REFERENCE_COUNTRY, syncCountries, type CountryCode } from "../lib/countries";
import { SYNC_CONFIG as CFG } from "./config";
import { countryFacts, type CountryFacts } from "./country-facts";
import { runBackfillSync } from "./backfill";
import { runCollectionsSync } from "./collections";
import { runDeparturesSync } from "./departures";
import { runLinksSync } from "./links";
import { mergeAndUpsertRatings } from "./ratings-store";
import { addUsage, readUsage } from "./usage";
import { anyMovieRow, movieHomeAnywhere, movieInTheatersAnywhere, movieListedAnywhere } from "./country-sql";
import { reflagTheaters, runTheatersSync, theatersPendingCondCountry } from "./theaters";
import { runArrivalRefresh, runUpcomingSync } from "./upcoming";
import { runWatchlistSync } from "./watchlist";
import {
  detailsEveryDays,
  firstUsRelease,
  homeReleaseDate,
  isListed,
  nextRefreshAt,
  sortTitle,
} from "./logic";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SyncDb = PgDatabase<any, typeof schema>;

type Phase = "discover" | "details" | "done";
interface Cursor {
  phase: Phase;
  startedAt: string;
  passIdx: number;
  page: number;
  candidates: number[]; // ids found by discover (deduped)
  queue: number[]; // ids still needing details this cycle
  stats: { discovered: number; detailed: number; failed: number; ratingsFetched: number; mdblistCalls: number };
}

export interface SyncSummary {
  phase: Phase;
  finished: boolean;
  startedAt: string;
  discovered: number;
  detailsRemaining: number;
  detailed: number;
  failed: number;
  ratingsFetched: number;
  mdblistCallsThisRun: number;
  mdblistCallsToday: number;
  listed: number;
  available: number;
  /** Movies the theaters step looked at this cycle, and how many candidates are still waiting. */
  theatersRemaining: number;
  /** "Coming soon" candidates still waiting. */
  upcomingRemaining: number;
  /** Movies in US theaters right now. */
  inTheaters: number;
  /** Back catalog (2000 to the year before the cutoff): years finished / total, the year in progress (null when done), movies fetched this run, listed back-catalog movies. */
  backfill: { yearsDone: number; yearsTotal: number; year: number | null; fetched: number; listed: number; ratingsCalls: number };
  /** Saved movies re-checked this run, and "now streaming" notifications created. */
  watchlistChecked: number;
  watchlistNotified: number;
  /** "New part of a series" and "part arrived" notifications created. */
  elapsedMs: number;
}

const today = () => new Date().toISOString().slice(0, 10);

async function getState<T>(db: SyncDb, key: string): Promise<T | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key));
  return (row?.value as T) ?? null;
}
async function setState(db: SyncDb, key: string, value: unknown) {
  await db
    .insert(syncState)
    .values({ key, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}

/** Day the sync first ran (see homeReleaseDate). Set once. */
async function trackingStarted(db: SyncDb): Promise<string> {
  const v = await getState<string>(db, "tracking_started");
  if (v) return v;
  const t = today();
  await setState(db, "tracking_started", t);
  return t;
}

/** `sync_state` keys of a country's own tracking start and "its first collection is done" mark (the reference country predates both). */
export const trackingKey = (c: CountryCode) => (c === REFERENCE_COUNTRY ? "tracking_started" : `tracking_started:${c}`);
export const readyKey = (c: CountryCode) => `country_ready:${c}`;

/** Per country: the day tracking started (null: not yet) and whether its first collection is still running. The reference country is always ready. One query for all the countries' marks. */
async function countryTracking(db: SyncDb, countries: CountryCode[]): Promise<Map<CountryCode, { trackingStarted: string | null; bootstrapping: boolean }>> {
  const out = new Map<CountryCode, { trackingStarted: string | null; bootstrapping: boolean }>();
  const others = countries.filter((c) => c !== REFERENCE_COUNTRY);
  const marks = new Map(
    others.length ? (await db.select().from(syncState).where(inArray(syncState.key, others.flatMap((c) => [trackingKey(c), readyKey(c)])))).map((r) => [r.key, r.value] as const) : [],
  );
  for (const c of countries) {
    if (c === REFERENCE_COUNTRY) out.set(c, { trackingStarted: await trackingStarted(db), bootstrapping: false });
    else out.set(c, { trackingStarted: (marks.get(trackingKey(c)) as string | undefined) ?? null, bootstrapping: !marks.get(readyKey(c)) });
  }
  return out;
}

/** The countries (other than the reference one, which is always ready) whose first collection is done: one query. */
export async function readyOthers(db: SyncDb, countries: CountryCode[]): Promise<Set<CountryCode>> {
  const others = countries.filter((c) => c !== REFERENCE_COUNTRY);
  if (!others.length) return new Set();
  const rows = await db.select({ key: syncState.key }).from(syncState).where(inArray(syncState.key, others.map(readyKey)));
  const keys = new Set(rows.map((r) => r.key));
  return new Set(others.filter((c) => keys.has(readyKey(c))));
}

// ── a. genres + providers/services ──────────────────────────────────────────
export async function refreshMeta(db: SyncDb) {
  // The watch providers of every synced country (one call each), merged by id: services are shared, so a provider Canada has and the US doesn't is just another service.
  const countries = [...new Set([REFERENCE_COUNTRY, ...syncCountries()])];
  const [genreList, perCountry] = await Promise.all([tmdb.getGenres(), Promise.all(countries.map((c) => tmdb.getProviders(c)))]);
  const providerList = [...new Map(perCountry.flat().map((p) => [p.provider_id, p])).values()];
  if (genreList.length) {
    await db
      .insert(genres)
      .values(genreList.map((g) => ({ id: g.id, name: g.name })))
      .onConflictDoUpdate({ target: genres.id, set: { name: sql`excluded.name` } });
  }
  await upsertProviders(db, providerList);
  // Re-map providers first seen via movie details too (not in TMDB's global list), so SERVICES edits apply to all.
  const known = new Set(providerList.map((p) => p.provider_id));
  const others = await db.select().from(providers);
  for (const p of others) {
    if (known.has(p.id)) continue;
    const s = mapProvider({ provider_id: p.id, provider_name: p.name });
    if (s.key !== p.serviceKey) {
      await db
        .insert(services)
        .values({ key: s.key, name: s.name, logoPath: p.logoPath, sortOrder: s.sortOrder, isFeatured: s.isFeatured })
        .onConflictDoNothing();
      await db.update(providers).set({ serviceKey: s.key }).where(eq(providers.id, p.id));
    }
  }
  // Drop services no provider maps to any more (after editing SERVICES in src/lib/services.ts).
  await db.execute(sql`delete from services s where not exists (select 1 from providers p where p.service_key = s.key)`);
  await fillServiceColors(db);
}

/** Brand colors for services that have none yet, from their TMDB logo (JPEG or PNG; failures are skipped and retried next sync). */
export async function fillServiceColors(db: SyncDb, opts: { all?: boolean } = {}) {
  const rows = await db.select({ key: services.key, logoPath: services.logoPath, brandColor: services.brandColor }).from(services);
  for (const r of rows) {
    if (!r.logoPath || BRAND_COLORS[r.key] || (r.brandColor && !opts.all)) continue;
    const color = await fetchLogoColor(r.logoPath);
    if (color) await db.update(services).set({ brandColor: color }).where(eq(services.key, r.key));
  }
}

/** Upsert raw providers and the services they map to (in provider-priority order for logos). */
export async function upsertProviders(db: SyncDb, list: tmdb.TmdbProvider[]) {
  if (!list.length) return;
  const mapped = list.map((p) => ({ p, s: mapProvider(p) }));
  const serviceRows = new Map<string, { key: string; name: string; logoPath: string | null; sortOrder: number; isFeatured: boolean; primary: boolean }>();
  for (const { p, s } of mapped) {
    const isPrimary = primaryProviderId(s.key) === p.provider_id;
    const existing = serviceRows.get(s.key);
    if (!existing || (isPrimary && !existing.primary) || (!existing.logoPath && p.logo_path)) {
      serviceRows.set(s.key, {
        key: s.key, name: s.name, sortOrder: s.sortOrder, isFeatured: s.isFeatured,
        logoPath: isPrimary || !existing || !existing.primary ? (p.logo_path ?? existing?.logoPath ?? null) : existing.logoPath,
        primary: isPrimary || !!existing?.primary,
      });
    }
  }
  await db
    .insert(services)
    .values([...serviceRows.values()].map(({ key, name, logoPath, sortOrder, isFeatured }) => ({ key, name, logoPath, sortOrder, isFeatured })))
    .onConflictDoUpdate({
      target: services.key,
      set: {
        name: sql`excluded.name`,
        sortOrder: sql`excluded.sort_order`,
        isFeatured: sql`excluded.is_featured`,
        // keep an existing logo if the new batch has none
        logoPath: sql`coalesce(excluded.logo_path, ${services.logoPath})`,
      },
    });
  await db
    .insert(providers)
    .values(mapped.map(({ p, s }) => ({
      id: p.provider_id, name: p.provider_name, logoPath: p.logo_path ?? null,
      displayPriority: p.display_priority ?? null, serviceKey: s.key,
    })))
    .onConflictDoUpdate({
      target: providers.id,
      set: {
        name: sql`excluded.name`,
        logoPath: sql`excluded.logo_path`,
        displayPriority: sql`excluded.display_priority`,
        serviceKey: sql`excluded.service_key`,
      },
    });
}

// ── c. per-movie details ────────────────────────────────────────────────────
export async function syncMovie(db: SyncDb, id: number): Promise<void> {
  let m: tmdb.TmdbMovieDetails;
  try {
    m = await tmdb.getMovie(id);
  } catch (err) {
    if (err instanceof tmdb.TmdbError && err.status === 404) {
      await db.update(movies).set({ isAvailable: false, isListed: false, upcomingTheatricalDate: null, upcomingHomeDate: null, upcomingHomeService: null, updatedAt: new Date() }).where(eq(movies.tmdbId, id));
      await db.delete(availability).where(eq(availability.movieId, id));
      await db
        .update(titleCountry)
        .set({ isAvailable: false, isListed: false, inTheaters: false, upcomingTheatricalDate: null, upcomingHomeDate: null, upcomingHomeService: null, upcomingHomeFallback: false, updatedAt: new Date() })
        .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id), sql`${titleCountry.country} <> ${REFERENCE_COUNTRY}`));
      return;
    }
    throw err;
  }
  const now = new Date();
  const countries = [...new Set([REFERENCE_COUNTRY, ...syncCountries()])];
  const tracking = await countryTracking(db, countries);

  const [existing] = await db
    .select({
      firstSeen: movies.firstSeenAvailable,
      mdblistDigitalDate: movies.mdblistDigitalDate,
      imdbVotes: ratings.imdbVotes,
      posterPath: movies.posterPath,
      posterColor: movies.posterColor,
      posterPalette: movies.posterPalette,
      trailerKey: movies.trailerKey,
    })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(eq(movies.tmdbId, id));
  const storedFull = await db
    .select({ country: titleCountry.country, firstSeen: titleCountry.firstSeenAvailable, upcomingHome: titleCountry.upcomingHomeDate })
    .from(titleCountry)
    .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id)));
  const storedRows = new Map(storedFull.map((r) => [r.country, r.firstSeen]));
  const wasComingSoon = new Map(storedFull.map((r) => [r.country, r.upcomingHome !== null]));
  const runtime = m.runtime && m.runtime > 0 ? m.runtime : null;

  // One set of facts per country from the same details call (every country's release dates and providers are in it). The reference country
  // (US) is also written to the legacy columns of `movies`, which a trigger mirrors into its `title_country` row.
  const facts = countries.map((c) =>
    countryFacts({
      country: c,
      movie: m,
      runtime,
      imdbVotes: existing?.imdbVotes ?? null,
      mdblistDigitalDate: existing?.mdblistDigitalDate ?? null,
      firstSeenAvailable: (c === REFERENCE_COUNTRY ? existing?.firstSeen : storedRows.get(c)) ?? null,
      wasComingSoon: wasComingSoon.get(c) ?? false,
      trackingStarted: tracking.get(c)!.trackingStarted,
      bootstrapping: tracking.get(c)!.bootstrapping,
      now,
    }),
  );
  const us = facts.find((f) => f.country === REFERENCE_COUNTRY)!;
  const provs = [...new Map(facts.flatMap((f) => f.providers).map((p) => [p.provider_id, p])).values()];

  // Poster palette (dominant / accent / shadow): only (re)computed for new movies, when the poster changed, or when we have none yet.
  // A failed fetch keeps whatever we had.
  const posterPath = m.poster_path ?? null;
  const fresh = existing?.posterPalette && existing.posterColor && existing.posterPath === posterPath ? null : await fetchPosterPalette(posterPath);
  const posterPalette = fresh ?? existing?.posterPalette ?? null;
  const posterColor = fresh?.dominant ?? existing?.posterColor ?? null;

  const values = {
    imdbId: m.imdb_id ?? m.external_ids?.imdb_id ?? null,
    // The series it belongs to rides along in the same call (src/sync/collections.ts fetches the collection itself).
    collectionId: typeof m.belongs_to_collection?.id === "number" ? m.belongs_to_collection.id : null,
    collectionCheckedAt: now,
    title: m.title,
    sortTitle: sortTitle(m.title),
    overview: m.overview ?? null,
    posterPath,
    posterColor,
    posterPalette,
    // Videos ride along in the same TMDB call; keep the old key if TMDB lists none this time.
    trailerKey: pickTrailerKey(m.videos?.results) ?? existing?.trailerKey ?? null,
    backdropPath: m.backdrop_path ?? null,
    runtime,
    adult: !!m.adult,
    originalLanguage: m.original_language ?? null,
    tmdbPopularity: m.popularity ?? null,
    tmdbVoteAverage: m.vote_average ?? null,
    tmdbVoteCount: m.vote_count ?? null,
    usTheatricalDate: us.theatricalDate,
    usDigitalDate: us.digitalDate,
    usPhysicalDate: us.physicalDate,
    firstUsReleaseDate: us.firstReleaseDate,
    firstSeenAvailable: us.firstSeenAvailable,
    homeReleaseDate: us.homeReleaseDate,
    upcomingTheatricalDate: us.upcomingTheatricalDate,
    upcomingHomeDate: us.upcomingHomeDate,
    upcomingHomeService: us.upcomingHomeService,
    upcomingCheckedAt: now,
    isAvailable: us.isAvailable,
    isListed: us.isListed,
    detailsFetchedAt: now,
    updatedAt: now,
  };

  await db.transaction(async (tx) => {
    if (m.genres?.length) {
      await tx.insert(genres).values(m.genres.map((g) => ({ id: g.id, name: g.name }))).onConflictDoNothing();
    }
    if (provs.length) {
      const known = new Set((await tx.select({ id: providers.id }).from(providers).where(inArray(providers.id, provs.map((p) => p.provider_id)))).map((r) => r.id));
      const unknown = provs.filter((p) => !known.has(p.provider_id));
      if (unknown.length) await upsertProviders(tx as unknown as SyncDb, unknown);
    }
    await tx.insert(movies).values({ tmdbId: id, ...values }).onConflictDoUpdate({ target: movies.tmdbId, set: values });
    await tx.delete(movieGenres).where(eq(movieGenres.movieId, id));
    if (m.genres?.length) await tx.insert(movieGenres).values(m.genres.map((g) => ({ movieId: id, genreId: g.id })));
    // Replace availability of the countries this run read (a run that knows fewer countries than the data must not wipe the others';
    // countries turned off are swept by retention).
    await tx.delete(availability).where(and(eq(availability.movieId, id), inArray(availability.country, facts.map((f) => f.country))));
    const offers = facts.flatMap((f) => f.rows.map((r) => ({ movieId: id, country: f.country, providerId: r.providerId, type: r.type, lastSeenAt: now })));
    if (offers.length) await tx.insert(availability).values(offers);
    await writeCountryRows(tx as unknown as SyncDb, id, facts, storedRows, now);
  });
}

/**
 * One `title_country` row per country the title matters in. The reference country's row is kept by the trigger on `movies` (from the legacy
 * columns), so only its certification is set here; other countries are written in full, but only when the title matters there (it is on a
 * service, has a release date there, or already has a row): a title nobody in Canada can watch gets no Canadian row. The theaters flags are
 * written by the theaters step, never here.
 */
async function writeCountryRows(db: SyncDb, id: number, facts: CountryFacts[], stored: Map<string, string | null>, now: Date) {
  for (const f of facts) {
    if (f.country === REFERENCE_COUNTRY) {
      await db.update(titleCountry).set({ certification: f.certification }).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id), eq(titleCountry.country, f.country)));
      continue;
    }
    // (Its own theatrical date or an announced date; the digital / physical dates may be borrowed from the US and say nothing about this country.)
    const matters = f.rows.length > 0 || stored.has(f.country) || f.theatricalDate !== null || f.upcomingTheatricalDate !== null || f.upcomingHomeDate !== null;
    if (!matters) continue;
    const set = {
      isAvailable: f.isAvailable,
      isListed: f.isListed,
      firstSeenAvailable: f.firstSeenAvailable,
      certification: f.certification,
      theatricalDate: f.theatricalDate,
      digitalDate: f.digitalDate,
      physicalDate: f.physicalDate,
      firstReleaseDate: f.firstReleaseDate,
      homeReleaseDate: f.homeReleaseDate,
      homeDateFallback: f.homeDateFallback,
      upcomingTheatricalDate: f.upcomingTheatricalDate,
      upcomingHomeDate: f.upcomingHomeDate,
      upcomingHomeService: f.upcomingHomeService,
      upcomingHomeFallback: f.upcomingHomeFallback,
      upcomingCheckedAt: now,
      updatedAt: now,
    };
    await db
      .insert(titleCountry)
      .values({ mediaType: "movie", tmdbId: id, country: f.country, ...set })
      .onConflictDoUpdate({ target: [titleCountry.mediaType, titleCountry.tmdbId, titleCountry.country], set });
  }
}

// ── e. ratings ──────────────────────────────────────────────────────────────
/** The sync_state flags that say a recovery queue was seen empty (it can't refill: a fetch moves `fetched_at` past the cutoff). */
export const RT_RECOVERY_DONE_KEY = "rt_recovery_done";

type RatingsOpts = {
  theatersOnly?: boolean; upcomingOnly?: boolean; backfillOnly?: boolean; rtRecovery?: boolean;
  /** With `rtRecovery`: run even when the queue was flagged done (the `pnpm sync:rt-recovery` script). */
  force?: boolean;
};

/**
 * Movies worth rating (everything in the junk filter except vote counts) that are missing or due.
 * `rtRecovery`: instead, the listed movies whose Tomatometer is blank from a fetch before `rtRecovery.fetchedBefore` (MDBList returned
 * blank RT values then), most IMDb-voted first; a fetch moves `fetched_at` past the date, so a movie leaves this queue by itself.
 */
export async function dueForRatings(db: SyncDb, limit: number, opts: RatingsOpts = {}) {
  const now = new Date();
  const todayET = todayUS(now);
  const cutoff = CFG.releaseCutoff;
  // All of this in ANY synced country (a movie only Canada can watch is rated like any other; scores are global).
  // New releases at home (first release on / after the cutoff).
  const home = anyMovieRow(sql`title_country.is_available and title_country.first_release_date >= ${cutoff}`);
  // The back catalog (listed, first release before the cutoff): its own, capped queue (see runRatings), most notable first.
  const catalog = anyMovieRow(sql`title_country.is_listed and title_country.is_available and title_country.first_release_date < ${cutoff}`);
  // An announced theatrical or home date that still counts (ahead, or released but not arrived: the same rule as the Coming soon lists).
  const upcoming = anyMovieRow(or(soonCondCountry("theaters", todayET), soonCondCountry("home", todayET))!);
  // Theater candidates that aren't flagged yet (they may only lack IMDb votes: the rating decides, see isInTheaters).
  const theaterPending = anyMovieRow(theatersPendingCondCountry(todayET, now));
  const inTheaters = movieInTheatersAnywhere;
  return db
    .select({ id: movies.tmdbId, home: movieHomeAnywhere, listed: sql<boolean>`coalesce(${movies.isListed} or ${movieListedAnywhere}, false)`, inTheaters: sql<boolean>`coalesce(${inTheaters}, false)`, upcoming: sql<boolean>`coalesce(${upcoming}, false)` })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(
      and(
        eq(movies.adult, false),
        // Movies at home that are new enough, movies in theaters (also when not streaming), and "Coming soon" movies
        // (festival / press screenings give early scores). `theatersOnly` is the in-theaters step's own pass.
        opts.rtRecovery
          ? and(or(movies.isListed, movieListedAnywhere), isNull(ratings.rtCritic), lt(ratings.fetchedAt, new Date(`${CFG.rtRecovery.fetchedBefore}T00:00:00Z`)))
          : and(
              opts.backfillOnly
                ? catalog
                : opts.theatersOnly ? or(inTheaters, theaterPending) : opts.upcomingOnly ? upcoming : or(home, inTheaters, theaterPending, upcoming),
              or(isNull(ratings.movieId), isNull(ratings.nextRefreshAt), lte(ratings.nextRefreshAt, now)),
            ),
      ),
    )
    // In-theater movies first (their scores move fastest), then newest at home. The back catalog: the most voted (best known) first.
    .orderBy(...(opts.rtRecovery
      ? [sql`${ratings.imdbVotes} desc nulls last`, sql`${movies.tmdbVoteCount} desc nulls last`, desc(movies.tmdbId)]
      : opts.backfillOnly
      ? [sql`${movies.tmdbVoteCount} desc nulls last`, desc(movies.tmdbId)]
      : [sql`${inTheaters} desc`, sql`${movieHomeAnywhere} desc nulls last`, desc(movies.tmdbId)]))
    .limit(limit);
}

/** Fetch ratings in batches until the budget/daily cap runs out. Returns movies rated and calls used. */
export async function runRatings(db: SyncDb, deadline: number, opts: RatingsOpts = {}): Promise<{ fetched: number; calls: number; moreDue: boolean }> {
  // A recovery whose queue was seen empty is skipped without a query against the movie tables.
  if (opts.rtRecovery && !opts.force && (await getState(db, RT_RECOVERY_DONE_KEY))) return { fetched: 0, calls: 0, moreDue: false };
  // The back catalog has its own daily allowance on top of the shared cap (new releases are always rated first and never wait for it).
  // Same for the Tomatometer recovery (its own counter and cap). Every pass leaves the TV job's share of the shared cap alone.
  const ownKey = opts.rtRecovery ? "mdblist_rt_recovery_usage" : opts.backfillOnly ? "mdblist_backfill_usage" : null;
  const ownCap = opts.rtRecovery ? CFG.rtRecovery.movieDailyCap : CFG.backfill.mdblistDailyCap;
  let shared = await readUsage(db, "mdblist_usage");
  let own = ownKey ? await readUsage(db, ownKey) : null;
  // Counters are bumped atomically (page views and TV add to `mdblist_usage` meanwhile) and the cap is checked against the DB's total.
  const count = async (n: number) => {
    if (n <= 0) return;
    shared = await addUsage(db, "mdblist_usage", n);
    if (ownKey) own = await addUsage(db, ownKey, n);
  };
  let fetched = 0;
  let calls = 0;
  const batchSize = CFG.mdblistBatchSize;
  while (Date.now() < deadline) {
    // TV's reserve: what TV may still spend today of its own allowance stays out of the movies' reach.
    const tvLeft = Math.max(0, CFG.tv.mdblist.dailyCap - (await readUsage(db, "mdblist_tv_usage")).count);
    if (shared.count >= CFG.mdblistDailyCap - tvLeft || (own && own.count >= ownCap) || (mdbState.remaining !== null && mdbState.remaining <= 50)) {
      return { fetched, calls, moreDue: false }; // out of budget today; leftovers wait for the next cycle
    }
    const batch = await dueForRatings(db, batchSize, opts);
    if (!batch.length) {
      if (opts.rtRecovery) await setState(db, RT_RECOVERY_DONE_KEY, { at: new Date().toISOString() });
      return { fetched, calls, moreDue: false };
    }
    let items;
    const reqBefore = mdbState.requests;
    try {
      items = await fetchBatch(batch.map((b) => b.id));
    } catch (err) {
      // Count every attempt (retries and 429s included) against the daily cap.
      await count(mdbState.requests - reqBefore);
      if (err instanceof MdbListRateLimitError) return { fetched, calls, moreDue: false };
      throw err;
    }
    calls += mdbState.requests - reqBefore;
    await count(mdbState.requests - reqBefore);

    const parsed = new Map<number, ReturnType<typeof parseRatings>>();
    const digital = new Map<number, string>();
    for (const it of items) {
      const tid = itemTmdbId(it);
      if (tid === null) continue;
      parsed.set(tid, parseRatings(it.ratings));
      if (typeof it.released_digital === "string" && /^\d{4}-\d{2}-\d{2}/.test(it.released_digital)) {
        digital.set(tid, it.released_digital.slice(0, 10));
      }
    }
    const now = new Date();
    const byId = new Map(batch.map((b) => [b.id, b]));
    // Not found → an empty fetch (a row, so we don't re-ask until the next refresh). Blank scores never replace stored ones (mergeAndUpsertRatings).
    await mergeAndUpsertRatings(db, "movie", batch.map((b) => ({ id: b.id, parsed: parsed.get(b.id) ?? parseRatings([]) })), now, (id, merged, rtBlankRuns) => {
      const b = byId.get(id)!;
      return nextRefreshAt(b.home, now, CFG, b.inTheaters, b.upcoming, { ...merged, listed: b.listed, rtBlankRuns });
    });
    for (const b of batch) {
      const dd = digital.get(b.id);
      if (dd) await db.update(movies).set({ mdblistDigitalDate: dd }).where(eq(movies.tmdbId, b.id));
      fetched++;
    }
    await relist(db, batch.map((b) => b.id));
    // IMDb votes just arrived: a movie in theaters that only lacked them is flagged now (not on tomorrow's run).
    for (const country of syncCountries()) await reflagTheaters(db, batch.map((b) => b.id), new Date(), country);
  }
  return { fetched, calls, moreDue: true };
}

/** Recompute isListed and homeReleaseDate (after ratings change IMDb votes / MDBList digital date). */
export async function relist(db: SyncDb, ids: number[]) {
  const started = await trackingStarted(db);
  const rows = await db
    .select({ m: movies, imdbVotes: ratings.imdbVotes })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(inArray(movies.tmdbId, ids));
  for (const { m, imdbVotes } of rows) {
    const listed = isListed({ ...m, imdbVotes });
    const home = homeReleaseDate({ ...m, trackingStarted: started });
    const firstUs = firstUsRelease(m);
    if (listed !== m.isListed || home !== m.homeReleaseDate || firstUs !== m.firstUsReleaseDate) {
      await db.update(movies).set({ isListed: listed, homeReleaseDate: home, firstUsReleaseDate: firstUs }).where(eq(movies.tmdbId, m.tmdbId));
    }
  }
  await relistCountries(db, ids);
}

/**
 * Re-evaluate `is_listed` in every other synced country (after the IMDb votes changed: a title with few TMDB votes but many IMDb votes
 * qualifies). Only the listing: the dates of such a row come from `syncMovie`, which knows which of them are the country's own.
 */
export async function relistCountries(db: SyncDb, ids: number[]) {
  for (const country of syncCountries()) {
    if (country === REFERENCE_COUNTRY) continue;
    const rows = await db
      .select({ m: movies, c: titleCountry, imdbVotes: ratings.imdbVotes })
      .from(movies)
      .innerJoin(titleCountry, and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, movies.tmdbId), eq(titleCountry.country, country)))
      .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
      .where(inArray(movies.tmdbId, ids));
    for (const { m, c, imdbVotes } of rows) {
      // The row's first release date stands in as the one date (what the catalog floor and the era look at).
      const listed = isListed({ adult: m.adult, runtime: m.runtime, isAvailable: c.isAvailable, usTheatricalDate: c.firstReleaseDate, usDigitalDate: null, usPhysicalDate: null, tmdbVoteCount: m.tmdbVoteCount, imdbVotes });
      if (listed !== c.isListed) await db.update(titleCountry).set({ isListed: listed }).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, m.tmdbId), eq(titleCountry.country, country)));
    }
  }
}

/** `relist` for every movie we have, in chunks (after the listing rules changed, e.g. the catalog now reaches back to 2000). Returns how many rows changed. */
export async function relistAll(db: SyncDb): Promise<number> {
  const ids = (await db.select({ id: movies.tmdbId }).from(movies).orderBy(movies.tmdbId)).map((r) => r.id);
  let changed = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const before = await db.select({ id: movies.tmdbId, l: movies.isListed, h: movies.homeReleaseDate }).from(movies).where(inArray(movies.tmdbId, chunk));
    await relist(db, chunk);
    const after = new Map((await db.select({ id: movies.tmdbId, l: movies.isListed, h: movies.homeReleaseDate }).from(movies).where(inArray(movies.tmdbId, chunk))).map((r) => [r.id, r]));
    for (const b of before) {
      const a = after.get(b.id);
      if (a && (a.l !== b.l || a.h !== b.h)) changed++;
    }
  }
  return changed;
}

// ── b. discovery ────────────────────────────────────────────────────────────
type DiscoverPass = { country: CountryCode; /** Release types (the reference country only: other countries have too few dates for that). */ releaseTypes?: string; monetization: string };
export function discoverPasses(): DiscoverPass[] {
  const passes: DiscoverPass[] = [];
  for (const releaseTypes of CFG.discover.releaseTypes)
    for (const monetization of CFG.discover.monetization) passes.push({ country: REFERENCE_COUNTRY, releaseTypes, monetization });
  // Every other synced country: what can be watched there (new releases), whatever TMDB's release dates there say.
  for (const country of syncCountries()) {
    if (country === REFERENCE_COUNTRY) continue;
    for (const monetization of CFG.discover.monetization) passes.push({ country, monetization });
  }
  return passes;
}

/** Is a known, available movie due for a details / availability re-check? New releases (every day) always; older eras every few days. */
export function detailsDue(firstUs: string | null, fetchedAt: Date | null, now: number): boolean {
  const every = detailsEveryDays(firstUs);
  if (every <= 1 || !fetchedAt) return true;
  // A little slack (6 h) so a run that starts slightly earlier than the one before it doesn't skip a whole interval.
  return now - fetchedAt.getTime() >= every * 86_400_000 - 6 * 3_600_000;
}

async function runDiscover(db: SyncDb, c: Cursor, deadline: number) {
  const passes = discoverPasses();
  const seen = new Set(c.candidates);
  let pages = 0;
  while (c.passIdx < passes.length && Date.now() < deadline) {
    const pass = passes[c.passIdx];
    const res = pass.releaseTypes
      ? await tmdb.discoverMovies({ releaseTypes: pass.releaseTypes, monetization: pass.monetization, page: c.page, releaseDateGte: CFG.releaseCutoff })
      : await tmdb.discoverWatchable({ country: pass.country, monetization: pass.monetization, page: c.page, releaseDateGte: CFG.releaseCutoff, minVotes: CFG.discover.watchableMinVotes });
    for (const r of res.results) seen.add(r.id);
    if (c.page >= Math.min(res.total_pages, CFG.discover.maxPages)) {
      c.passIdx++;
      c.page = 1;
    } else {
      c.page++;
    }
    if (++pages % 5 === 0) {
      c.candidates = [...seen];
      await setState(db, "sync", c);
    }
  }
  c.candidates = [...seen];
  await setState(db, "sync", c);
  if (c.passIdx < passes.length) return;
  // Also re-check movies we already know are available, so ones that left every service get hidden. New releases every cycle;
  // the back catalog (an old film's availability rarely changes) by era: every few days / weekly (SYNC_CONFIG.eras).
  // (available in any synced country; the tier follows the earliest first release we know of anywhere)
  const known = await db
    .select({ id: movies.tmdbId, firstUs: sql<string | null>`coalesce(${movies.firstUsReleaseDate}, (select min(c.first_release_date) from title_country c where c.media_type = 'movie' and c.tmdb_id = ${movies.tmdbId}))`, fetched: movies.detailsFetchedAt })
    .from(movies)
    .where(sql`(${movies.isAvailable} or exists (select 1 from title_country c where c.media_type = 'movie' and c.tmdb_id = ${movies.tmdbId} and c.is_available))`);
  const now = Date.now();
  for (const k of known) if (detailsDue(k.firstUs, k.fetched, now)) seen.add(k.id);
  c.queue = [...seen];
  c.candidates = [];
  c.stats.discovered = c.queue.length;
  c.phase = "details";
  await setState(db, "sync", c);
}

async function runDetails(db: SyncDb, c: Cursor, deadline: number) {
  let chunks = 0;
  while (c.queue.length && Date.now() < deadline) {
    const chunk = c.queue.splice(0, CFG.detailsConcurrency);
    const results = await Promise.allSettled(chunk.map((id) => syncMovie(db, id)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") c.stats.detailed++;
      else {
        c.stats.failed++;
        console.error(`details failed for ${chunk[i]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
    if (++chunks % 5 === 0) await setState(db, "sync", c); // queue JSON is large; save every few chunks
  }
  await setState(db, "sync", c);
}

// ── driver ──────────────────────────────────────────────────────────────────
export async function runSync(db: SyncDb, opts: { budgetMs?: number } = {}): Promise<SyncSummary> {
  const t0 = Date.now();
  const budget = opts.budgetMs ?? CFG.runBudgetMs;
  const deadline = t0 + budget;
  const detailsDeadline = t0 + budget * CFG.detailsBudgetShare;
  const callsBefore = mdbState.requests;

  let c = await getState<Cursor>(db, "sync");
  // A cycle finished recently (e.g. stopped by the MDBList daily cap): don't redo discovery, just retry ratings.
  const recentlyDone = c?.phase === "done" && Date.now() - new Date(c.startedAt).getTime() < CFG.minCycleGapMs;
  const stale = c && Date.now() - new Date(c.startedAt).getTime() > CFG.maxCycleAgeMs;
  if (!c || (c.phase === "done" && !recentlyDone) || stale) {
    c = {
      phase: "discover", startedAt: new Date().toISOString(), passIdx: 0, page: 1, candidates: [], queue: [],
      stats: { discovered: 0, detailed: 0, failed: 0, ratingsFetched: 0, mdblistCalls: 0 },
    };
    await setState(db, "sync", c);
  }
  await refreshMeta(db);

  // Arrival refresh, first: titles whose announced home date has come are re-read on every run (not on the Coming soon step's 12-hour
  // rhythm and not behind the main cycle's long details queue), so one that arrived moves from Coming soon to Now within hours. A failure never breaks the sync.
  try {
    for (const country of syncCountries()) await runArrivalRefresh(db, syncMovie, { deadline: t0 + budget * CFG.upcoming.arrival.budgetShare, country });
  } catch (err) {
    console.error("arrival refresh failed:", err instanceof Error ? err.message : err);
  }

  if (c.phase === "discover") await runDiscover(db, c, deadline);
  if (c.phase === "details") await runDetails(db, c, detailsDeadline);

  // Movies in US theaters (own candidate lists; resumable). Runs before the watchlist step so a theater movie that just went
  // to digital is seen as available in time for "now streaming" notifications. A failure never breaks the sync.
  let theatersRemaining = 0;
  try {
    for (const country of syncCountries()) {
      const th = await runTheatersSync(db, syncMovie, { deadline: t0 + budget * CFG.theatersBudgetShare, country });
      theatersRemaining += th.remaining;
    }
  } catch (err) {
    console.error("theaters step failed:", err instanceof Error ? err.message : err);
  }

  // "Coming soon": movies with announced future US dates (TMDB only; resumable). A failure never breaks the sync.
  let upcomingRemaining = 0;
  try {
    for (const country of syncCountries()) {
      const up = await runUpcomingSync(db, syncMovie, { deadline: t0 + budget * CFG.upcoming.budgetShare, country });
      upcomingRemaining += up.remaining;
    }
  } catch (err) {
    console.error("upcoming step failed:", err instanceof Error ? err.message : err);
  }

  // Saved movies that aren't streaming yet: re-check them and notify the people waiting. Never lets a failure here break the sync.
  let watchlistChecked = 0;
  let watchlistNotified = 0;
  try {
    const w = await runWatchlistSync(db, syncMovie, { deadline });
    watchlistChecked = w.checked;
    watchlistNotified = w.notified;
  } catch (err) {
    console.error("watchlist step failed:", err instanceof Error ? err.message : err);
  }

  // Movie series: collections of the movies we hold (the movie page's series row). Never breaks the sync.
  try {
    await runCollectionsSync(db, { deadline });
  } catch (err) {
    console.error("collections step failed:", err instanceof Error ? err.message : err);
  }

  let ratingsMoreDue = false;
  if (Date.now() < deadline) {
    const r = await runRatings(db, deadline);
    c.stats.ratingsFetched += r.fetched;
    c.stats.mdblistCalls += r.calls;
    ratingsMoreDue = r.moreDue;
  }
  // Back catalog (2000 …): after everything about new releases, with its own time share and its own MDBList allowance
  // (SYNC_CONFIG.backfill). A failure never breaks the sync.
  let backfillState = { done: true, year: null as number | null, yearsDone: 0, yearsTotal: 0, fetched: 0 };
  let backfillRatingsCalls = 0;
  let backfillMoreDue = false;
  if (Date.now() < deadline) {
    try {
      // The reference country's back catalog is the summary's; every other country has its own scan, which only has to be done too.
      for (const country of syncCountries()) {
        const b = await runBackfillSync(db, syncMovie, { deadline: t0 + budget * CFG.backfill.budgetShare, relistAll, country });
        if (country === REFERENCE_COUNTRY) backfillState = { done: b.done && backfillState.done, year: b.year, yearsDone: b.yearsDone, yearsTotal: b.yearsTotal, fetched: b.fetched };
        else backfillState.done = backfillState.done && b.done;
      }
    } catch (err) {
      console.error("backfill step failed:", err instanceof Error ? err.message : err);
    }
  }
  if (Date.now() < deadline) {
    try {
      const r = await runRatings(db, deadline, { backfillOnly: true });
      c.stats.ratingsFetched += r.fetched;
      c.stats.mdblistCalls += r.calls;
      backfillRatingsCalls = r.calls;
      backfillMoreDue = r.moreDue;
    } catch (err) {
      console.error("back catalog ratings failed:", err instanceof Error ? err.message : err);
    }
  }
  // Tomatometer recovery (listed movies whose RT was blank in the Nov 23–24 bulk fetch): last of the ratings passes, so it only spends what
  // the regular ones left (own daily cap, see SYNC_CONFIG.rtRecovery). A failure never breaks the sync.
  let rtRecoveryMoreDue = false;
  if (Date.now() < deadline) {
    try {
      const r = await runRatings(db, deadline, { rtRecovery: true });
      c.stats.ratingsFetched += r.fetched;
      c.stats.mdblistCalls += r.calls;
      rtRecoveryMoreDue = r.moreDue;
    } catch (err) {
      console.error("rt recovery failed:", err instanceof Error ? err.message : err);
    }
  }
  // Streaming departure alerts: the sweep (every 3 days, a small monthly share of the Streaming Availability quota) goes BEFORE the links step,
  // which keeps that share for it; the notifier is DB-only and runs every time. Never lets a failure here break the sync.
  try {
    await runDeparturesSync(db);
  } catch (err) {
    console.error("departures step failed:", err instanceof Error ? err.message : err);
  }
  // Direct watch links (own small daily allowance of an API quota); never lets a failure here break the sync.
  if (Date.now() < deadline) {
    try {
      await runLinksSync(db, { deadline });
    } catch (err) {
      console.error("links step failed:", err instanceof Error ? err.message : err);
    }
  }
  // Whatever time the steps above left goes back to the main cycle's details queue (they often have nothing to do, and the queue is the long pole:
  // the Dec 22 cycle of 10,858 titles needed ~70 minutes at the details share alone).
  if (c.phase === "details" && c.queue.length > 0 && Date.now() < deadline) {
    try {
      await runDetails(db, c, deadline);
    } catch (err) {
      console.error("details (leftover time) failed:", err instanceof Error ? err.message : err);
    }
  }
  const finished = (c.phase === "details" || c.phase === "done") && c.queue.length === 0 && !ratingsMoreDue && theatersRemaining === 0 && upcomingRemaining === 0 && backfillState.done && !backfillMoreDue && !rtRecoveryMoreDue;
  if (finished) {
    c.phase = "done";
    await setState(db, "sync", c);
    await setState(db, "last_completed", { at: new Date().toISOString(), stats: c.stats });
  } else {
    await setState(db, "sync", c);
  }

  const [counts] = await db
    .select({
      listed: sql<number>`count(*) filter (where ${movies.isListed})`.mapWith(Number),
      available: sql<number>`count(*) filter (where ${movies.isAvailable})`.mapWith(Number),
      inTheaters: sql<number>`count(*) filter (where ${movies.inTheaters})`.mapWith(Number),
      catalogListed: sql<number>`count(*) filter (where ${movies.isListed} and ${movies.firstUsReleaseDate} < ${CFG.releaseCutoff})`.mapWith(Number),
    })
    .from(movies);
  const usage = await readUsage(db, "mdblist_usage");
  return {
    phase: c.phase,
    finished,
    startedAt: c.startedAt,
    discovered: c.stats.discovered,
    detailsRemaining: c.queue.length,
    detailed: c.stats.detailed,
    failed: c.stats.failed,
    ratingsFetched: c.stats.ratingsFetched,
    mdblistCallsThisRun: mdbState.requests - callsBefore,
    mdblistCallsToday: usage.count,
    listed: counts.listed,
    available: counts.available,
    theatersRemaining,
    upcomingRemaining,
    inTheaters: counts.inTheaters,
    backfill: { yearsDone: backfillState.yearsDone, yearsTotal: backfillState.yearsTotal, year: backfillState.year, fetched: backfillState.fetched, listed: counts.catalogListed, ratingsCalls: backfillRatingsCalls },
    watchlistChecked,
    watchlistNotified,
    elapsedMs: Date.now() - t0,
  };
}
