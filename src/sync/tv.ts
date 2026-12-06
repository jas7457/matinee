/**
 * TV sync (a separate catalog from movies; rules in tv-logic.ts and PLAN.md → TV shows). Resumable and time-boxed like the movie sync:
 * `runTvSync` does as much as its deadline allows and keeps its cursor in sync_state ("tv_sync"); call it again to continue.
 *
 * Cycle: meta (tv genres + providers) → discover candidates (announced premieres, recent premieres, year by year since 2000, older
 * long-running shows) → per-show details (TMDB `/tv/{id}`: availability, seasons, dates) → MDBList show scores (its own daily
 * allowance on top of the shared 950-call cap). No Streaming Availability calls (TV logos link to TMDB's watch page).
 *
 * Runs as its own step after the movie sync (`pnpm sync:tv`, a separate job in .github/workflows/sync.yml), so it never starves movies.
 */
import { and, desc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { providers, shows, showAvailability, showGenres, showRatings, syncState, titleCountry, tvGenres } from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import { fetchBatch, itemTmdbId, MdbListRateLimitError, mdbState, mergeRatings, parseRatings } from "../lib/mdblist";
import { fetchPosterPalette } from "../lib/poster-color";
import { pickTrailerKey } from "../lib/trailer";
import * as tmdb from "../lib/tmdb";
import { REFERENCE_COUNTRY, syncCountries, type CountryCode } from "../lib/countries";
import { SYNC_CONFIG as CFG } from "./config";
import { extractAvailability, sortTitle } from "./logic";
import { showAvailableAnywhere, showListedAnywhere } from "./country-sql";
import { readyOthers, upsertProviders, type SyncDb } from "./run";
import {
  compactNetworks,
  episodeRunTime,
  isShowListed,
  nextShowRefreshAt,
  seasonDates,
  showDetailsDue,
  showEraFor,
  contentRating,
} from "./tv-logic";

const TV = CFG.tv;
const KEY = "tv_sync";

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
const utcToday = () => new Date().toISOString().slice(0, 10);

// ── meta ────────────────────────────────────────────────────────────────────
/** TV genres (they differ from the movie ones) and the US providers TMDB lists for TV (merged into the shared services). */
export async function refreshTvMeta(db: SyncDb) {
  const countries = [...new Set([REFERENCE_COUNTRY, ...syncCountries()])];
  const [genreList, perCountry] = await Promise.all([tmdb.getTvGenres(), Promise.all(countries.map((c) => tmdb.getTvProviders(c)))]);
  const providerList = [...new Map(perCountry.flat().map((p) => [p.provider_id, p])).values()];
  if (genreList.length) {
    await db
      .insert(tvGenres)
      .values(genreList.map((g) => ({ id: g.id, name: g.name })))
      .onConflictDoUpdate({ target: tvGenres.id, set: { name: sql`excluded.name` } });
  }
  await upsertProviders(db, providerList);
}

// ── one show ────────────────────────────────────────────────────────────────
/** Fetch one show from TMDB and store it (row, genres, availability), applying the catalog rules. 404 = gone: hidden. */
export async function syncShow(db: SyncDb, id: number, now = new Date()): Promise<void> {
  let d: tmdb.TmdbTvDetails;
  try {
    d = await tmdb.getTv(id);
  } catch (err) {
    if (err instanceof tmdb.TmdbError && err.status === 404) {
      await db.update(shows).set({ isAvailable: false, isListed: false, nextSeasonNumber: null, nextSeasonAirDate: null, nextEpisodeAirDate: null, updatedAt: now }).where(eq(shows.tmdbId, id));
      await db.delete(showAvailability).where(eq(showAvailability.showId, id));
      await db
        .update(titleCountry)
        .set({ isAvailable: false, isListed: false, updatedAt: now })
        .where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, id), sql`${titleCountry.country} <> ${REFERENCE_COUNTRY}`));
      return;
    }
    throw err;
  }
  const today = todayUS(now);
  const dates = seasonDates(d, today);
  const countries = [...new Set([REFERENCE_COUNTRY, ...syncCountries()])];
  const countryOffers = new Map(countries.map((c) => [c, extractAvailability({ "watch/providers": d["watch/providers"] }, c)]));
  const { rows } = countryOffers.get(REFERENCE_COUNTRY)!;
  const allProvs = [...new Map([...countryOffers.values()].flatMap((o) => o.providers).map((p) => [p.provider_id, p])).values()];
  const isAvailable = rows.length > 0;

  const [existing] = await db
    .select({
      firstSeen: shows.firstSeenAvailable,
      imdbVotes: showRatings.imdbVotes,
      posterPath: shows.posterPath,
      posterColor: shows.posterColor,
      posterPalette: shows.posterPalette,
      trailerKey: shows.trailerKey,
    })
    .from(shows)
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(eq(shows.tmdbId, id));

  const firstAirDate = d.first_air_date || null;
  const lastAirDate = d.last_air_date || null;
  const genreIds = (d.genres ?? []).map((g) => g.id);
  const listed = isShowListed(
    {
      adult: !!d.adult, genreIds, isAvailable, firstAirDate, lastAirDate,
      latestSeasonAirDate: dates.latest?.airDate ?? null, nextSeasonAirDate: dates.next?.airDate ?? null,
      tmdbVoteCount: d.vote_count ?? null, tmdbPopularity: d.popularity ?? null, imdbVotes: existing?.imdbVotes ?? null,
    },
    today,
  );

  // The other countries' rows: availability, listing (the same catalog rules on that country's own availability), first seen, certification.
  // Season and episode dates are the same everywhere (TMDB has none per country).
  const stored = new Map((await db.select({ country: titleCountry.country, firstSeen: titleCountry.firstSeenAvailable }).from(titleCountry).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, id)))).map((r) => [r.country, r.firstSeen]));
  const readySet = await readyOthers(db, countries);
  const otherRows: { country: CountryCode; isAvailable: boolean; isListed: boolean; firstSeenAvailable: string | null; certification: string | null }[] = [];
  for (const c of countries) {
    if (c === REFERENCE_COUNTRY) continue;
    const avail = countryOffers.get(c)!.rows.length > 0;
    if (!avail && !stored.has(c)) continue; // a show nobody there can watch gets no row
    const ready = readySet.has(c);
    otherRows.push({
      country: c,
      isAvailable: avail,
      isListed: isShowListed(
        {
          adult: !!d.adult, genreIds, isAvailable: avail, firstAirDate, lastAirDate,
          latestSeasonAirDate: dates.latest?.airDate ?? null, nextSeasonAirDate: dates.next?.airDate ?? null,
          tmdbVoteCount: d.vote_count ?? null, tmdbPopularity: d.popularity ?? null, imdbVotes: existing?.imdbVotes ?? null,
        },
        today,
      ),
      firstSeenAvailable: stored.get(c) ?? (avail && ready ? utcToday() : null),
      certification: contentRating(d, c),
    });
  }

  // Poster palette: only for new shows, a changed poster, or when we have none yet (a failed fetch keeps what we had).
  const posterPath = d.poster_path ?? null;
  const fresh = existing?.posterPalette && existing.posterColor && existing.posterPath === posterPath ? null : await fetchPosterPalette(posterPath);

  const values = {
    imdbId: d.external_ids?.imdb_id ?? null,
    name: d.name,
    sortName: sortTitle(d.name),
    originalName: d.original_name ?? null,
    originalLanguage: d.original_language ?? null,
    overview: d.overview || null,
    tagline: d.tagline || null,
    firstAirDate,
    lastAirDate,
    status: d.status ?? null,
    type: d.type ?? null,
    numberOfSeasons: dates.numberOfSeasons,
    numberOfEpisodes: dates.numberOfEpisodes,
    episodeRunTime: episodeRunTime(d),
    contentRating: contentRating(d, REFERENCE_COUNTRY),
    networks: compactNetworks(d),
    createdBy: (d.created_by ?? []).map((c) => ({ id: c.id, name: c.name })),
    originCountry: d.origin_country ?? [],
    seasons: dates.seasons,
    posterPath,
    backdropPath: d.backdrop_path ?? null,
    posterColor: fresh?.dominant ?? existing?.posterColor ?? null,
    posterPalette: fresh ?? existing?.posterPalette ?? null,
    trailerKey: pickTrailerKey(d.videos?.results) ?? existing?.trailerKey ?? null,
    recommendedIds: (d.recommendations?.results ?? []).map((r) => r.id).slice(0, 20),
    tmdbPopularity: d.popularity ?? null,
    tmdbVoteAverage: d.vote_average ?? null,
    tmdbVoteCount: d.vote_count ?? null,
    adult: !!d.adult,
    latestSeasonNumber: dates.latest?.number ?? null,
    latestSeasonAirDate: dates.latest?.airDate ?? null,
    nextSeasonNumber: dates.next?.number ?? null,
    nextSeasonAirDate: dates.next?.airDate ?? null,
    nextEpisodeAirDate: dates.nextEpisodeAirDate,
    isAvailable,
    isListed: listed,
    firstSeenAvailable: existing?.firstSeen ?? (isAvailable ? today : null),
    detailsFetchedAt: now,
    availabilityCheckedAt: now,
    updatedAt: now,
  };

  await db.transaction(async (tx) => {
    if (d.genres?.length) await tx.insert(tvGenres).values(d.genres.map((g) => ({ id: g.id, name: g.name }))).onConflictDoNothing();
    if (allProvs.length) {
      const known = new Set((await tx.select({ id: providers.id }).from(providers).where(inArray(providers.id, allProvs.map((p) => p.provider_id)))).map((r) => r.id));
      const unknown = allProvs.filter((p) => !known.has(p.provider_id));
      if (unknown.length) await upsertProviders(tx as unknown as SyncDb, unknown);
    }
    await tx.insert(shows).values({ tmdbId: id, ...values }).onConflictDoUpdate({ target: shows.tmdbId, set: values });
    await tx.delete(showGenres).where(eq(showGenres.showId, id));
    if (d.genres?.length) await tx.insert(showGenres).values(d.genres.map((g) => ({ showId: id, genreId: g.id })));
    // Only the countries this run read (see syncMovie).
    await tx.delete(showAvailability).where(and(eq(showAvailability.showId, id), inArray(showAvailability.country, countries)));
    const offers = countries.flatMap((c) => countryOffers.get(c)!.rows.map((r) => ({ showId: id, country: c, providerId: r.providerId, type: r.type, lastSeenAt: now })));
    if (offers.length) await tx.insert(showAvailability).values(offers);
    for (const r of otherRows) {
      const set = { isAvailable: r.isAvailable, isListed: r.isListed, firstSeenAvailable: r.firstSeenAvailable, certification: r.certification, updatedAt: now };
      await tx.insert(titleCountry).values({ mediaType: "tv", tmdbId: id, country: r.country, ...set }).onConflictDoUpdate({ target: [titleCountry.mediaType, titleCountry.tmdbId, titleCountry.country], set });
    }
  });
}

// ── discovery ───────────────────────────────────────────────────────────────
export type TvPass = {
  kind: "upcoming" | "recent" | "year" | "legacy";
  year?: number;
  params: Omit<Parameters<typeof tmdb.discoverTv>[0], "page">;
  maxPages: number;
  /** Stop paging once a page's most popular show is below this (popularity-sorted passes). */
  stopBelowPopularity?: number;
  /** Skip candidates below this popularity (announced premieres without votes). */
  minPopularity?: number;
};

/** The discover passes of a cycle started on `today` (US date): announced premieres, recent premieres, each year since the floor, older long-running shows. */
export function tvPasses(today: string, cfg = CFG): TvPass[] {
  const tv = cfg.tv;
  const withoutGenres = tv.excludedGenres;
  const passes: TvPass[] = [
    {
      // Announced premieres have no providers yet (no watch region), so this pass is the same for every country and runs once.
      kind: "upcoming",
      params: { watchable: false, firstAirFrom: today, firstAirTo: addDays(today, tv.discover.upcomingDays), sortBy: "popularity.desc", withoutGenres },
      maxPages: tv.discover.upcomingMaxPages,
      stopBelowPopularity: tv.discover.stopBelowPopularity,
      minPopularity: tv.upcomingMinPopularity,
    },
  ];
  const floor = Number(tv.listFrom.slice(0, 4));
  // The reference country first (its params carry no `country`), then every other synced country's own watch providers.
  const countries = [REFERENCE_COUNTRY, ...syncCountries().filter((c) => c !== REFERENCE_COUNTRY)];
  for (const country of countries) {
    const watchable = { monetization: tv.discover.monetization, withoutGenres, ...(country === REFERENCE_COUNTRY ? {} : { country }) };
    passes.push({
      kind: "recent",
      params: { ...watchable, firstAirFrom: addDays(today, -tv.discover.recentDays), firstAirTo: today, sortBy: "popularity.desc" },
      maxPages: tv.discover.recentMaxPages,
      stopBelowPopularity: tv.discover.stopBelowPopularity,
    });
    for (let year = Number(today.slice(0, 4)); year >= floor; year--) {
      passes.push({
        kind: "year",
        year,
        params: { ...watchable, firstAirFrom: `${year}-01-01`, firstAirTo: `${year}-12-31`, minVotes: showEraFor(`${year}-06-30`, cfg).minTmdbVotes, sortBy: "vote_count.desc" },
        maxPages: tv.discover.maxPages,
      });
    }
    // Shows that began before the floor but kept airing since (long-running).
    passes.push({
      kind: "legacy",
      params: { ...watchable, firstAirTo: addDays(tv.listFrom, -1), airDateGte: tv.listFrom, minVotes: showEraFor(null, cfg).minTmdbVotes, sortBy: "vote_count.desc" },
      maxPages: tv.discover.maxPages,
    });
  }
  return passes;
}

type Phase = "discover" | "details" | "done";
interface TvCursor {
  phase: Phase;
  startedAt: string;
  /** US date the passes were built on (stable for the whole cycle, so resuming continues the same list). */
  passDay: string;
  passIdx: number;
  page: number;
  ids: number[];
  queue: number[];
  stats: { discovered: number; queued: number; detailed: number; failed: number };
}

const fresh = (): TvCursor => ({
  phase: "discover", startedAt: new Date().toISOString(), passDay: todayUS(), passIdx: 0, page: 1, ids: [], queue: [],
  stats: { discovered: 0, queued: 0, detailed: 0, failed: 0 },
});

async function runDiscover(db: SyncDb, c: TvCursor, deadline: number) {
  const passes = tvPasses(c.passDay);
  const seen = new Set(c.ids);
  let pages = 0;
  while (c.passIdx < passes.length && Date.now() < deadline) {
    const pass = passes[c.passIdx];
    const res = await tmdb.discoverTv({ ...pass.params, page: c.page });
    for (const r of res.results) {
      if (pass.minPopularity !== undefined && (r.popularity ?? 0) < pass.minPopularity) continue;
      seen.add(r.id);
    }
    const top = res.results.length ? Math.max(...res.results.map((r) => r.popularity ?? 0)) : 0;
    const stop = pass.stopBelowPopularity !== undefined && top < pass.stopBelowPopularity;
    if (stop || res.results.length === 0 || c.page >= Math.min(res.total_pages, pass.maxPages)) {
      c.passIdx++;
      c.page = 1;
    } else {
      c.page++;
    }
    if (++pages % 5 === 0) {
      c.ids = [...seen];
      await setState(db, KEY, c);
    }
  }
  c.ids = [...seen];
  if (c.passIdx < passes.length) {
    await setState(db, KEY, c);
    return;
  }
  c.stats.discovered = c.ids.length;
  c.queue = await buildQueue(db, c.ids, new Date());
  c.stats.queued = c.queue.length;
  c.ids = [];
  c.phase = "details";
  await setState(db, KEY, c);
}

/**
 * Which shows to fetch this cycle: tracked ones (listed or available) that are due by their tier (airing daily, returning every 3 days,
 * ended weekly), first, then unknown candidates, then untracked known ones whose details are stale.
 */
export async function buildQueue(db: SyncDb, discovered: number[], now: Date): Promise<number[]> {
  const rows = await db
    .select({
      id: shows.tmdbId, isListed: shows.isListed, isAvailable: shows.isAvailable, status: shows.status,
      // Worth refreshing: listed or available in any synced country (a show only Canada has is not "listed" in the US columns).
      matters: sql<boolean>`(${shows.isListed} or ${shows.isAvailable} or ${showListedAnywhere} or ${showAvailableAnywhere})`,
      latestSeasonAirDate: shows.latestSeasonAirDate, nextSeasonAirDate: shows.nextSeasonAirDate, nextEpisodeAirDate: shows.nextEpisodeAirDate,
      detailsFetchedAt: shows.detailsFetchedAt,
    })
    .from(shows);
  const known = new Map(rows.map((r) => [r.id, r]));
  const due: number[] = [];
  for (const r of rows) if (r.matters && showDetailsDue(r, now)) due.push(r.id);
  const dueSet = new Set(due);
  const unknown: number[] = [];
  const stale: number[] = [];
  const fresh = TV.freshDetailsDays * 86_400_000;
  for (const id of discovered) {
    if (dueSet.has(id)) continue;
    const k = known.get(id);
    if (!k) unknown.push(id);
    else if (!k.matters && (!k.detailsFetchedAt || now.getTime() - k.detailsFetchedAt.getTime() >= fresh)) stale.push(id);
  }
  return [...due, ...unknown, ...stale];
}

async function runDetails(db: SyncDb, c: TvCursor, deadline: number) {
  let chunks = 0;
  while (c.queue.length && Date.now() < deadline) {
    const chunk = c.queue.splice(0, TV.detailsConcurrency);
    const results = await Promise.allSettled(chunk.map((id) => syncShow(db, id)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") c.stats.detailed++;
      else {
        c.stats.failed++;
        console.error(`[tv] details failed for ${chunk[i]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
    if (++chunks % 5 === 0) await setState(db, KEY, c);
  }
  if (!c.queue.length) c.phase = "done";
  await setState(db, KEY, c);
}

// ── ratings (MDBList, show-level) ───────────────────────────────────────────
type Usage = { date: string; count: number };
const usageOf = (u: Usage | null): Usage => (u && u.date === utcToday() ? u : { date: utcToday(), count: 0 });

/** Atomically add `n` calls to a per-day counter in sync_state (same `{ date, count }` shape as `mdblist_usage`; a new day starts over) and return the new value. */
async function addUsage(db: SyncDb, key: string, n: number, today = utcToday()): Promise<Usage> {
  const [row] = await db
    .insert(syncState)
    .values({ key, value: { date: today, count: n } })
    .onConflictDoUpdate({
      target: syncState.key,
      set: {
        value: sql`case when ${syncState.value}->>'date' = ${today}
          then jsonb_build_object('date', ${today}::text, 'count', coalesce((${syncState.value}->>'count')::int, 0) + ${n}::int)
          else jsonb_build_object('date', ${today}::text, 'count', ${n}::int) end`,
        updatedAt: new Date(),
      },
    })
    .returning({ value: syncState.value });
  return row.value as Usage;
}

/**
 * Shows worth rating (catalog rules except notability, so IMDb votes can still qualify a quiet show) that are missing or due.
 * `rtRecovery`: instead, the listed shows whose Tomatometer is blank from a fetch before `rtRecovery.fetchedBefore` (MDBList returned
 * blank RT values then), most IMDb-voted first; a fetch moves `fetched_at` past the date, so a show leaves this queue by itself.
 */
export async function dueShowRatings(db: SyncDb, limit: number, now = new Date(), opts: { rtRecovery?: boolean } = {}) {
  const today = todayUS(now);
  const from = TV.listFrom;
  const excluded = sql.join(TV.excludedGenres.map((g) => sql`${g}`), sql`, `);
  return db
    .select({
      id: shows.tmdbId, status: shows.status, lastAirDate: shows.lastAirDate, latestSeasonAirDate: shows.latestSeasonAirDate,
      nextSeasonAirDate: shows.nextSeasonAirDate, nextEpisodeAirDate: shows.nextEpisodeAirDate,
    })
    .from(shows)
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(
      opts.rtRecovery
        ? and(
            eq(shows.adult, false),
            or(shows.isListed, showListedAnywhere),
            isNull(showRatings.rtCritic),
            lt(showRatings.fetchedAt, new Date(`${CFG.rtRecovery.fetchedBefore}T00:00:00Z`)),
          )
        : and(
            eq(shows.adult, false),
            or(eq(shows.isAvailable, true), showAvailableAnywhere, sql`${shows.nextSeasonAirDate} >= ${addDays(today, -TV.arrivalGraceDays)}`),
            sql`greatest(${shows.firstAirDate}, ${shows.lastAirDate}, ${shows.latestSeasonAirDate}, ${shows.nextSeasonAirDate}) >= ${from}`,
            sql`not exists (select 1 from show_genres g where g.show_id = ${shows.tmdbId} and g.genre_id in (${excluded}))`,
            or(isNull(showRatings.showId), isNull(showRatings.nextRefreshAt), lte(showRatings.nextRefreshAt, now)),
          ),
    )
    // Unrated listed shows first, then the newest season. The recovery: the most IMDb-voted first.
    .orderBy(
      ...(opts.rtRecovery
        ? [sql`${showRatings.imdbVotes} desc nulls last`, sql`${shows.tmdbVoteCount} desc nulls last`, desc(shows.tmdbId)]
        : [sql`(${shows.isListed} or ${showListedAnywhere}) desc`, sql`(${showRatings.showId} is null) desc`, sql`${shows.latestSeasonAirDate} desc nulls last`, desc(shows.tmdbId)]),
    )
    .limit(limit);
}

/** Recompute `is_listed` after IMDb votes arrived (a show with few TMDB votes but many IMDb votes qualifies). */
export async function relistShows(db: SyncDb, ids: number[], now = new Date()) {
  if (!ids.length) return;
  const today = todayUS(now);
  const rows = await db
    .select({ s: shows, imdbVotes: showRatings.imdbVotes, genreIds: sql<number[]>`coalesce(array(select genre_id from show_genres where show_id = ${shows.tmdbId}), '{}')` })
    .from(shows)
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(inArray(shows.tmdbId, ids));
  for (const { s, imdbVotes, genreIds } of rows) {
    const listed = isShowListed({ ...s, genreIds, imdbVotes, latestSeasonAirDate: s.latestSeasonAirDate, nextSeasonAirDate: s.nextSeasonAirDate }, today);
    if (listed !== s.isListed) await db.update(shows).set({ isListed: listed }).where(eq(shows.tmdbId, s.tmdbId));
    // Every other synced country: the same rules on that country's own availability.
    for (const c of syncCountries()) {
      if (c === REFERENCE_COUNTRY) continue;
      const [row] = await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, s.tmdbId), eq(titleCountry.country, c)));
      if (!row) continue;
      const here = isShowListed({ ...s, genreIds, imdbVotes, isAvailable: row.isAvailable }, today);
      if (here !== row.isListed) await db.update(titleCountry).set({ isListed: here }).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, s.tmdbId), eq(titleCountry.country, c)));
    }
  }
}

/** Fetch show scores in batches of 100 until the deadline or the day's allowance runs out. TV's own cap (250/day) sits inside the shared 950. */
export async function runShowRatings(db: SyncDb, deadline: number, opts: { rtRecovery?: boolean } = {}): Promise<{ fetched: number; calls: number; moreDue: boolean }> {
  let shared = usageOf(await getState<Usage>(db, "mdblist_usage"));
  let own = usageOf(await getState<Usage>(db, "mdblist_tv_usage"));
  // The Tomatometer recovery has its own, smaller allowance (also counted in TV's and the shared one).
  const ownKey = opts.rtRecovery ? "mdblist_tv_rt_recovery_usage" : null;
  let recovery = ownKey ? usageOf(await getState<Usage>(db, ownKey)) : null;
  let fetched = 0;
  let calls = 0;
  const count = async (n: number) => {
    if (n <= 0) return;
    shared = await addUsage(db, "mdblist_usage", n);
    own = await addUsage(db, "mdblist_tv_usage", n);
    if (ownKey) recovery = await addUsage(db, ownKey, n);
  };
  while (Date.now() < deadline) {
    if (shared.count >= CFG.mdblistDailyCap || own.count >= TV.mdblist.dailyCap || (recovery && recovery.count >= CFG.rtRecovery.tvDailyCap) || (mdbState.remaining !== null && mdbState.remaining <= 50)) {
      return { fetched, calls, moreDue: false };
    }
    const batch = await dueShowRatings(db, CFG.mdblistBatchSize, new Date(), opts);
    if (!batch.length) return { fetched, calls, moreDue: false };
    let items;
    const before = mdbState.requests;
    try {
      items = await fetchBatch(batch.map((b) => b.id), "show");
    } catch (err) {
      await count(mdbState.requests - before);
      if (err instanceof MdbListRateLimitError) return { fetched, calls, moreDue: false };
      throw err;
    }
    calls += mdbState.requests - before;
    await count(mdbState.requests - before);

    const parsed = new Map<number, ReturnType<typeof parseRatings>>();
    for (const it of items) {
      const tid = itemTmdbId(it);
      if (tid !== null) parsed.set(tid, parseRatings(it.ratings));
    }
    const now = new Date();
    const stored = new Map((await db.select().from(showRatings).where(inArray(showRatings.showId, batch.map((b) => b.id)))).map((r) => [r.showId, r]));
    for (const b of batch) {
      // Unknown to MDBList → an empty fetch (a row, so we don't ask again until the next refresh). Blank values never replace what we have.
      const merged = mergeRatings(stored.get(b.id), parsed.get(b.id) ?? parseRatings([]));
      const row = { ...merged, fetchedAt: now, nextRefreshAt: nextShowRefreshAt(b, now, CFG, merged) };
      await db.insert(showRatings).values({ showId: b.id, ...row }).onConflictDoUpdate({ target: showRatings.showId, set: row });
      fetched++;
    }
    await relistShows(db, batch.map((b) => b.id), now);
  }
  return { fetched, calls, moreDue: true };
}

// ── driver ──────────────────────────────────────────────────────────────────
export interface TvSummary {
  phase: Phase;
  /** Discovery finished, the details queue is empty and no scores are waiting for budget. */
  finished: boolean;
  discovered: number;
  queued: number;
  detailsRemaining: number;
  detailed: number;
  failed: number;
  ratingsFetched: number;
  mdblistCallsThisRun: number;
  mdblistCallsTv: number;
  mdblistCallsToday: number;
  tracked: number;
  listed: number;
  now: number;
  rated: number;
  elapsedMs: number;
}

export async function tvCounts(db: SyncDb) {
  const [r] = await db
    .select({
      tracked: sql<number>`count(*)`.mapWith(Number),
      listed: sql<number>`count(*) filter (where ${shows.isListed})`.mapWith(Number),
      now: sql<number>`count(*) filter (where ${shows.isListed} and ${shows.isAvailable})`.mapWith(Number),
      rated: sql<number>`count(*) filter (where exists (select 1 from show_ratings r where r.show_id = ${shows.tmdbId} and r.fetched_at is not null and (r.rt_critic is not null or r.rt_audience is not null or r.imdb_rating is not null)))`.mapWith(Number),
    })
    .from(shows);
  return r;
}

/** One time-boxed pass of the TV sync. `force` starts a new discovery cycle now. */
export async function runTvSync(db: SyncDb, opts: { deadline: number; force?: boolean }): Promise<TvSummary> {
  const t0 = Date.now();
  const callsBefore = mdbState.requests;
  let c = await getState<TvCursor>(db, KEY);
  const age = c ? Date.now() - new Date(c.startedAt).getTime() : Infinity;
  const restart = !c || opts.force || (c.phase === "done" && age >= TV.recheckGapMs) || age > 3 * 86_400_000;
  if (restart) {
    c = fresh();
    await setState(db, KEY, c);
  }
  const cur = c!;
  const detailsDeadline = t0 + (opts.deadline - t0) * 0.7;

  await refreshTvMeta(db);
  if (cur.phase === "discover") await runDiscover(db, cur, opts.deadline);
  if (cur.phase === "details") await runDetails(db, cur, detailsDeadline);

  let ratingsFetched = 0;
  let moreRatings = false;
  if (Date.now() < opts.deadline) {
    try {
      const r = await runShowRatings(db, opts.deadline);
      ratingsFetched = r.fetched;
      moreRatings = r.moreDue;
      // Last: the Tomatometer recovery only spends what the regular pass left (own daily cap, SYNC_CONFIG.rtRecovery).
      if (Date.now() < opts.deadline) {
        const rec = await runShowRatings(db, opts.deadline, { rtRecovery: true });
        ratingsFetched += rec.fetched;
        moreRatings = moreRatings || rec.moreDue;
      }
    } catch (err) {
      console.error("[tv] ratings failed:", err instanceof Error ? err.message : err);
    }
  }
  const finished = cur.phase === "done" && !moreRatings;
  const counts = await tvCounts(db);
  const own = usageOf(await getState<Usage>(db, "mdblist_tv_usage"));
  const shared = usageOf(await getState<Usage>(db, "mdblist_usage"));
  return {
    phase: cur.phase,
    finished,
    discovered: cur.stats.discovered,
    queued: cur.stats.queued,
    detailsRemaining: cur.queue.length,
    detailed: cur.stats.detailed,
    failed: cur.stats.failed,
    ratingsFetched,
    mdblistCallsThisRun: mdbState.requests - callsBefore,
    mdblistCallsTv: own.count,
    mdblistCallsToday: shared.count,
    ...counts,
    elapsedMs: Date.now() - t0,
  };
}
