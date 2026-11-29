/**
 * Resumable, time-boxed sync pipeline. Each call to runSync() does as much as the
 * budget allows and stores a cursor in sync_state; call again to continue.
 *
 * Cycle: meta (genres/services) → discover candidates → per-movie details → ratings → done.
 */
import { and, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { availability, genres, movieGenres, movies, providers, ratings, services, syncState } from "../db/schema";
import { fetchBatch, itemTmdbId, MdbListRateLimitError, mdbState, parseRatings } from "../lib/mdblist";
import { todayUS } from "../lib/format";
import { soonCond } from "../lib/soon-sql";
import { pickTrailerKey } from "../lib/trailer";
import { fetchLogoColor, fetchPosterPalette } from "../lib/poster-color";
import { BRAND_COLORS, mapProvider, primaryProviderId } from "../lib/services";
import * as tmdb from "../lib/tmdb";
import { SYNC_CONFIG as CFG } from "./config";
import { runBackfillSync } from "./backfill";
import { runCollectionsSync } from "./collections";
import { runDeparturesSync } from "./departures";
import { runLinksSync } from "./links";
import { reflagTheaters, runTheatersSync, theatersPendingCond } from "./theaters";
import { runUpcomingSync } from "./upcoming";
import { extractUsReleases, upcomingFields } from "./upcoming-logic";
import { runWatchlistSync } from "./watchlist";
import {
  detailsEveryDays,
  extractAvailability,
  extractUsReleaseDates,
  firstUsRelease,
  homeReleaseDate,
  looksLikePreorder,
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

// ── a. genres + providers/services ──────────────────────────────────────────
export async function refreshMeta(db: SyncDb) {
  const [genreList, providerList] = await Promise.all([tmdb.getGenres(), tmdb.getUsProviders()]);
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
      return;
    }
    throw err;
  }
  const now = new Date();
  const dates = extractUsReleaseDates(m.release_dates?.results);
  const { rows, providers: provs } = extractAvailability(m);
  const preorder = looksLikePreorder({ ...dates, types: rows.map((r) => r.type) }, today());
  const isAvailable = rows.length > 0 && !preorder;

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
  const firstSeenAvailable = existing?.firstSeen ?? (isAvailable ? today() : null);
  const home = homeReleaseDate({
    ...dates, firstSeenAvailable, mdblistDigitalDate: existing?.mdblistDigitalDate ?? null, trackingStarted: await trackingStarted(db),
  });
  const runtime = m.runtime && m.runtime > 0 ? m.runtime : null;
  const listed = isListed({
    adult: !!m.adult, runtime, isAvailable, ...dates,
    tmdbVoteCount: m.vote_count ?? null, imdbVotes: existing?.imdbVotes ?? null,
  });

  // "Coming soon": announced future US dates (real ones only), for movies notable enough to list.
  const usr = extractUsReleases(m.release_dates?.results);
  const onServices = [...new Set(rows.filter((r) => r.type !== "rent" && r.type !== "buy").map((r) => mapProvider(provs.find((p) => p.provider_id === r.providerId)!).key))];
  const upcoming = upcomingFields(
    {
      adult: !!m.adult, runtime, posterPath: m.poster_path ?? null, popularity: m.popularity ?? null, voteCount: m.vote_count ?? null,
      hasCertification: usr.hasCertification, ...dates, releases: usr.releases, isAvailable, onServices,
      imdbVotes: existing?.imdbVotes ?? null, mdblistDigitalDate: existing?.mdblistDigitalDate ?? null,
    },
    todayUS(now),
  );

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
    ...dates,
    firstUsReleaseDate: firstUsRelease(dates),
    firstSeenAvailable,
    homeReleaseDate: home,
    upcomingTheatricalDate: upcoming.theatricalDate,
    upcomingHomeDate: upcoming.homeDate,
    upcomingHomeService: upcoming.homeService,
    upcomingCheckedAt: now,
    isAvailable,
    isListed: listed,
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
    // Replace availability: refresh rows we still see, drop the rest.
    await tx.delete(availability).where(eq(availability.movieId, id));
    if (rows.length) await tx.insert(availability).values(rows.map((r) => ({ movieId: id, providerId: r.providerId, type: r.type, lastSeenAt: now })));
  });
}

// ── e. ratings ──────────────────────────────────────────────────────────────
async function mdblistUsage(db: SyncDb) {
  const u = await getState<{ date: string; count: number }>(db, "mdblist_usage");
  return u && u.date === today() ? u : { date: today(), count: 0 };
}

/** MDBList calls the back catalog used today (a part of `mdblist_usage`, which counts every call). */
async function backfillMdblistUsage(db: SyncDb) {
  const u = await getState<{ date: string; count: number }>(db, "mdblist_backfill_usage");
  return u && u.date === today() ? u : { date: today(), count: 0 };
}

/** Movies worth rating (everything in the junk filter except vote counts) that are missing or due. */
export async function dueForRatings(db: SyncDb, limit: number, opts: { theatersOnly?: boolean; upcomingOnly?: boolean; backfillOnly?: boolean } = {}) {
  const now = new Date();
  const todayET = todayUS(now);
  const cutoff = CFG.releaseCutoff;
  // New releases at home (first US release on / after the cutoff).
  const home = and(eq(movies.isAvailable, true), sql`${movies.firstUsReleaseDate} >= ${cutoff}`);
  // The back catalog (listed, first US release before the cutoff): its own, capped queue (see runRatings), most notable first.
  const catalog = and(eq(movies.isListed, true), eq(movies.isAvailable, true), sql`${movies.firstUsReleaseDate} < ${cutoff}`);
  // An announced theatrical or home date that still counts (ahead, or released but not arrived: the same rule as the Coming soon lists).
  const upcoming = or(soonCond("theaters", todayET), soonCond("home", todayET));
  // Theater candidates that aren't flagged yet (they may only lack IMDb votes: the rating decides, see isInTheaters).
  const theaterPending = theatersPendingCond(todayET, now);
  return db
    .select({ id: movies.tmdbId, home: movies.homeReleaseDate, inTheaters: movies.inTheaters, upcoming: sql<boolean>`coalesce(${upcoming}, false)` })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(
      and(
        eq(movies.adult, false),
        // Movies at home that are new enough, movies in theaters (also when not streaming), and "Coming soon" movies
        // (festival / press screenings give early scores). `theatersOnly` is the in-theaters step's own pass.
        opts.backfillOnly
          ? catalog
          : opts.theatersOnly ? or(eq(movies.inTheaters, true), theaterPending) : opts.upcomingOnly ? upcoming : or(home, eq(movies.inTheaters, true), theaterPending, upcoming),
        or(isNull(ratings.movieId), isNull(ratings.nextRefreshAt), lte(ratings.nextRefreshAt, now)),
      ),
    )
    // In-theater movies first (their scores move fastest), then newest at home. The back catalog: the most voted (best known) first.
    .orderBy(...(opts.backfillOnly
      ? [sql`${movies.tmdbVoteCount} desc nulls last`, desc(movies.tmdbId)]
      : [desc(movies.inTheaters), sql`${movies.homeReleaseDate} desc nulls last`, desc(movies.tmdbId)]))
    .limit(limit);
}

/** Fetch ratings in batches until the budget/daily cap runs out. Returns movies rated and calls used. */
export async function runRatings(db: SyncDb, deadline: number, opts: { theatersOnly?: boolean; upcomingOnly?: boolean; backfillOnly?: boolean } = {}): Promise<{ fetched: number; calls: number; moreDue: boolean }> {
  let usage = await mdblistUsage(db);
  // The back catalog has its own daily allowance on top of the shared cap (new releases are always rated first and never wait for it).
  let backfillUsage = opts.backfillOnly ? await backfillMdblistUsage(db) : null;
  let fetched = 0;
  let calls = 0;
  const batchSize = CFG.mdblistBatchSize;
  while (Date.now() < deadline) {
    if (usage.count >= CFG.mdblistDailyCap || (backfillUsage && backfillUsage.count >= CFG.backfill.mdblistDailyCap) || (mdbState.remaining !== null && mdbState.remaining <= 50)) {
      return { fetched, calls, moreDue: false }; // out of budget today; leftovers wait for the next cycle
    }
    const batch = await dueForRatings(db, batchSize, opts);
    if (!batch.length) return { fetched, calls, moreDue: false };
    let items;
    const reqBefore = mdbState.requests;
    try {
      items = await fetchBatch(batch.map((b) => b.id));
    } catch (err) {
      // Count every attempt (retries and 429s included) against the daily cap.
      usage = { date: usage.date, count: usage.count + (mdbState.requests - reqBefore) };
      await setState(db, "mdblist_usage", usage);
      if (backfillUsage) {
        backfillUsage = { date: backfillUsage.date, count: backfillUsage.count + (mdbState.requests - reqBefore) };
        await setState(db, "mdblist_backfill_usage", backfillUsage);
      }
      if (err instanceof MdbListRateLimitError) return { fetched, calls, moreDue: false };
      throw err;
    }
    calls += mdbState.requests - reqBefore;
    usage = { date: usage.date, count: usage.count + (mdbState.requests - reqBefore) };
    await setState(db, "mdblist_usage", usage);
    if (backfillUsage) {
      backfillUsage = { date: backfillUsage.date, count: backfillUsage.count + (mdbState.requests - reqBefore) };
      await setState(db, "mdblist_backfill_usage", backfillUsage);
    }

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
    for (const b of batch) {
      const r = parsed.get(b.id); // not found → empty ratings row so we don't re-ask until the next refresh
      const row = { ...(r ?? parseRatings([])), fetchedAt: now, nextRefreshAt: nextRefreshAt(b.home, now, CFG, b.inTheaters, b.upcoming) };
      await db.insert(ratings).values({ movieId: b.id, ...row }).onConflictDoUpdate({ target: ratings.movieId, set: row });
      const dd = digital.get(b.id);
      if (dd) await db.update(movies).set({ mdblistDigitalDate: dd }).where(eq(movies.tmdbId, b.id));
      fetched++;
    }
    await relist(db, batch.map((b) => b.id));
    // IMDb votes just arrived: a movie in theaters that only lacked them is flagged now (not on tomorrow's run).
    await reflagTheaters(db, batch.map((b) => b.id));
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
function discoverPasses() {
  const passes: { releaseTypes: string; monetization: string }[] = [];
  for (const releaseTypes of CFG.discover.releaseTypes)
    for (const monetization of CFG.discover.monetization) passes.push({ releaseTypes, monetization });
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
    const res = await tmdb.discoverMovies({ ...pass, page: c.page, releaseDateGte: CFG.releaseCutoff });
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
  const known = await db
    .select({ id: movies.tmdbId, firstUs: movies.firstUsReleaseDate, fetched: movies.detailsFetchedAt })
    .from(movies)
    .where(eq(movies.isAvailable, true));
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

  if (c.phase === "discover") await runDiscover(db, c, deadline);
  if (c.phase === "details") await runDetails(db, c, detailsDeadline);

  // Movies in US theaters (own candidate lists; resumable). Runs before the watchlist step so a theater movie that just went
  // to digital is seen as available in time for "now streaming" notifications. A failure never breaks the sync.
  let theatersRemaining = 0;
  try {
    const th = await runTheatersSync(db, syncMovie, { deadline: t0 + budget * CFG.theatersBudgetShare });
    theatersRemaining = th.remaining;
  } catch (err) {
    console.error("theaters step failed:", err instanceof Error ? err.message : err);
  }

  // "Coming soon": movies with announced future US dates (TMDB only; resumable). A failure never breaks the sync.
  let upcomingRemaining = 0;
  try {
    const up = await runUpcomingSync(db, syncMovie, { deadline: t0 + budget * CFG.upcoming.budgetShare });
    upcomingRemaining = up.remaining;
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
      const b = await runBackfillSync(db, syncMovie, { deadline: t0 + budget * CFG.backfill.budgetShare, relistAll });
      backfillState = { done: b.done, year: b.year, yearsDone: b.yearsDone, yearsTotal: b.yearsTotal, fetched: b.fetched };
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
  const finished = (c.phase === "details" || c.phase === "done") && c.queue.length === 0 && !ratingsMoreDue && theatersRemaining === 0 && upcomingRemaining === 0 && backfillState.done && !backfillMoreDue;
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
  const usage = await mdblistUsage(db);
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
