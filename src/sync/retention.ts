/**
 * TMDB data retention. TMDB's API Terms of Use (§1.C) don't allow caching TMDB information for longer than 6 months, so every row we
 * derived from TMDB is re-read from TMDB, or deleted, once it is older than `SYNC_CONFIG.retention.maxAgeDays` (150 days).
 *
 * What counts as TMDB-derived, and the timestamp that says how old it is:
 *   movies        `details_fetched_at`          (the `availability`, genre and rating rows hang off the movie row and go with it)
 *   shows         `details_fetched_at`          (same)
 *   collections   `fetched_at`
 *   season cache  `show_seasons.checked_at` / `.fetched_at` and the `show_episodes` of that show
 * (Scores come from MDBList, links from Streaming Availability: not TMDB. Person pages, similar titles and previews are only cached
 * by Next for hours / days. Providers and genres are re-read from TMDB by every sync run.)
 *
 * Rule per stale row, oldest first, a limited number per run so the TMDB rate limit and the job's time box hold:
 *   - listed (or in theaters / announced) or referenced by anybody (a shelf, a list, a notification, an episode watch / rating / review,
 *     a notification choice)  →  REFRESH it from TMDB (the normal `syncMovie` / `syncShow`);
 *   - otherwise  →  DELETE it (a page view fetches it again if somebody ever opens it).
 * A referenced row that TMDB no longer knows (404) can't be refreshed: its TMDB text and artwork are cleared instead (the title stays,
 * so the shelf still reads), and it is marked as read now. A user's own rows (shelves, ratings, reviews, lists, watches, notifications)
 * are never deleted by the TMDB sweep. Notifications store no TMDB data (the bell looks the title up by id), so a title with a notification
 * is "referenced": kept and refreshed; that includes the titles inside a friends' reviews bundle (`payload.entries`, no `tmdb_id` column).
 *
 * `pruneReadNotifications` (same step) is the other retention rule: READ notifications older than 90 days are deleted, unread ones stay until seen.
 * `pruneDepartures` (same step) deletes the streaming-departure rows whose day has passed.
 * `pruneCountries` (same step) deletes the per-country rows of countries that are switched off, and empty non-reference `title_country` rows.
 */
import { and, asc, eq, inArray, lt, notInArray, sql } from "drizzle-orm";
import { movieInTheatersAnywhere, movieListedAnywhere, movieUpcomingAnywhere, showListedAnywhere } from "./country-sql";
import { availability, collections, movies, notifications, showAvailability, showEpisodes, shows, showSeasons, titleCountry, titleDepartures, watchLinks } from "../db/schema";
import { REFERENCE_COUNTRY, syncCountries } from "../lib/countries";
import { todayUS } from "../lib/format";
import { SYNC_CONFIG } from "./config";
import { fetchAndStoreCollection, type CollectionRow } from "./collections";
import type { SyncDb } from "./run";
import { refreshShowSeasons, trackedShowIds, type RefreshResult } from "./tv-seasons";

const CFG = SYNC_CONFIG.retention;
export const TMDB_MAX_AGE_DAYS = CFG.maxAgeDays;
const DAY = 86_400_000;

/** Rows last read from TMDB before this are due. */
export const retentionCutoff = (now: Date, days: number = TMDB_MAX_AGE_DAYS) => new Date(now.getTime() - days * DAY);
/** The cutoff as a SQL value: a bare Date parameter inside `sql` isn't serialised by the production driver (postgres.js), an ISO string with a cast is. */
const cutoffSql = (now: Date) => sql`${retentionCutoff(now).toISOString()}::timestamptz`;

export type Action = "refresh" | "delete";
export interface Stale {
  id: number;
  action: Action;
  /** When it was last read from TMDB (the row's own timestamp). */
  at: Date;
}

// ── who needs a row ─────────────────────────────────────────────────────────
/** A movie that must stay (and so be refreshed): listed, in theaters, announced, or on someone's shelf / list / notifications. */
const movieKept = sql`(${movieListedAnywhere} or ${movieInTheatersAnywhere} or ${movieUpcomingAnywhere} or ${movies.isListed} or ${movies.inTheaters} or ${movies.upcomingTheatricalDate} is not null or ${movies.upcomingHomeDate} is not null
  or exists (select 1 from user_titles x where x.media_type = 'movie' and x.tmdb_id = ${movies.tmdbId})
  or exists (select 1 from list_items x where x.media_type = 'movie' and x.tmdb_id = ${movies.tmdbId})
  or exists (select 1 from notifications x where x.media_type = 'movie' and x.tmdb_id = ${movies.tmdbId})
  or exists (select 1 from notifications x where x.type = 'friend_review' and jsonb_path_exists(x.payload, '$.entries[*] ? (@.kind == "movie" && @.tmdbId == $id)', jsonb_build_object('id', ${movies.tmdbId})))
  or exists (select 1 from user_not_interested x where x.media_type = 'movie' and x.tmdb_id = ${movies.tmdbId}))`;

/** A show that must stay: listed, or on a shelf / list / notification, watched, rated, reviewed or given a notification choice. */
const showKept = sql`(${shows.isListed} or ${showListedAnywhere}
  or exists (select 1 from user_titles x where x.media_type = 'tv' and x.tmdb_id = ${shows.tmdbId})
  or exists (select 1 from list_items x where x.media_type = 'tv' and x.tmdb_id = ${shows.tmdbId})
  or exists (select 1 from notifications x where x.media_type = 'tv' and x.tmdb_id = ${shows.tmdbId})
  or exists (select 1 from notifications x where x.type = 'friend_review' and jsonb_path_exists(x.payload, '$.entries[*] ? (@.kind != "movie" && @.tmdbId == $id)', jsonb_build_object('id', ${shows.tmdbId})))
  or exists (select 1 from title_notify x where x.media_type = 'tv' and x.tmdb_id = ${shows.tmdbId})
  or exists (select 1 from user_not_interested x where x.media_type = 'tv' and x.tmdb_id = ${shows.tmdbId})
  or exists (select 1 from user_episode_watches x where x.show_id = ${shows.tmdbId})
  or exists (select 1 from user_season_ratings x where x.show_id = ${shows.tmdbId})
  or exists (select 1 from user_episode_ratings x where x.show_id = ${shows.tmdbId})
  or exists (select 1 from user_season_reviews x where x.show_id = ${shows.tmdbId}))`;

const movieAge = sql`coalesce(${movies.detailsFetchedAt}, ${movies.createdAt})`;
const showAge = sql`coalesce(${shows.detailsFetchedAt}, ${shows.createdAt})`;

// ── selection (pure reads) ──────────────────────────────────────────────────
/** Movies older than the limit, oldest first, each with what to do with it. */
export async function staleMovies(db: SyncDb, now: Date, limit: number = CFG.perRun): Promise<Stale[]> {
  const rows = await db
    .select({ id: movies.tmdbId, keep: sql<boolean>`${movieKept}`, at: sql<Date>`${movieAge}`.mapWith((v) => new Date(v)) })
    .from(movies)
    .where(sql`${movieAge} < ${cutoffSql(now)}`)
    .orderBy(asc(movieAge), asc(movies.tmdbId))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, action: r.keep ? "refresh" : "delete", at: r.at }));
}

/** Shows older than the limit, oldest first. */
export async function staleShows(db: SyncDb, now: Date, limit: number = CFG.perRun): Promise<Stale[]> {
  const rows = await db
    .select({ id: shows.tmdbId, keep: sql<boolean>`${showKept}`, at: sql<Date>`${showAge}`.mapWith((v) => new Date(v)) })
    .from(shows)
    .where(sql`${showAge} < ${cutoffSql(now)}`)
    .orderBy(asc(showAge), asc(shows.tmdbId))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, action: r.keep ? "refresh" : "delete", at: r.at }));
}

/** Collections older than the limit; kept (refreshed) while a movie of ours belongs to one, otherwise deleted. */
export async function staleCollections(db: SyncDb, now: Date, limit: number = CFG.perRun): Promise<Stale[]> {
  const rows = await db
    .select({ id: collections.id, keep: sql<boolean>`exists (select 1 from movies m where m.collection_id = ${collections.id})`, at: collections.fetchedAt })
    .from(collections)
    .where(lt(collections.fetchedAt, retentionCutoff(now)))
    .orderBy(asc(collections.fetchedAt), asc(collections.id))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, action: r.keep ? "refresh" : "delete", at: r.at }));
}

/**
 * Shows whose cached seasons / episodes are older than the limit (the season list not read, or a season's episodes not read, since the cutoff).
 * A tracked show is refreshed (`tracked`: someone follows it), any other show's cache is dropped (the normal 45-day prune already does that).
 */
export async function staleSeasonCaches(db: SyncDb, now: Date, limit: number = CFG.perRun): Promise<Stale[]> {
  const cut = cutoffSql(now);
  const rows = await db
    .select({ id: showSeasons.showId, at: sql<Date>`least(min(${showSeasons.checkedAt}), coalesce(min(${showSeasons.fetchedAt}), min(${showSeasons.checkedAt})))`.mapWith((v) => new Date(v)) })
    .from(showSeasons)
    .groupBy(showSeasons.showId)
    .having(sql`min(${showSeasons.checkedAt}) < ${cut} or min(${showSeasons.fetchedAt}) < ${cut}`)
    .orderBy(sql`2`, asc(showSeasons.showId))
    .limit(limit);
  if (!rows.length) return [];
  const tracked = new Set(await trackedShowIds(db));
  return rows.map((r) => ({ id: r.id, action: tracked.has(r.id) ? "refresh" : "delete", at: r.at }));
}

export interface Backlog {
  movies: { refresh: number; delete: number };
  shows: { refresh: number; delete: number };
  collections: { refresh: number; delete: number };
  seasonCaches: { refresh: number; delete: number };
}

const split = (rows: Stale[]) => ({ refresh: rows.filter((r) => r.action === "refresh").length, delete: rows.filter((r) => r.action === "delete").length });

/** How many rows are over the limit right now, per kind (what the next runs will work through). Counted in SQL: no rows are loaded. */
export async function retentionBacklog(db: SyncDb, now: Date): Promise<Backlog> {
  const count = (keep: ReturnType<typeof sql>) => ({
    refresh: sql<number>`count(*) filter (where ${keep})`.mapWith(Number),
    delete: sql<number>`count(*) filter (where not ${keep})`.mapWith(Number),
  });
  const [[m], [s], [c], q] = await Promise.all([
    db.select(count(movieKept)).from(movies).where(sql`${movieAge} < ${cutoffSql(now)}`),
    db.select(count(showKept)).from(shows).where(sql`${showAge} < ${cutoffSql(now)}`),
    db.select(count(sql`exists (select 1 from movies m where m.collection_id = ${collections.id})`)).from(collections).where(lt(collections.fetchedAt, retentionCutoff(now))),
    staleSeasonCaches(db, now, 1_000_000),
  ]);
  return { movies: m, shows: s, collections: c, seasonCaches: split(q) };
}

// ── notifications: read ones go after 90 days ───────────────────────────────
/** Read notifications older than this many days are deleted (unread ones stay until they are seen). */
export const NOTIFICATION_READ_MAX_AGE_DAYS = 90;
const NOTIFICATION_BATCH = 5000;

/**
 * Which rows `pruneReadNotifications` takes: READ (`read_at` set), last changed AND read more than 90 days ago (a row read today stays 90 days). `created_at` is the row's last content
 * change: a bundle (friends' reviews) that grows is moved to "now" and marked unread again; nothing else updates a row after it is made.
 * One exception: a `tv_season_announced` row doubles as the "already told" marker while the premiere is still ahead (the step would announce the
 * season again), so it stays until the season's date has passed.
 */
const prunable = (now: Date) => {
  const cutoff = sql`${retentionCutoff(now, NOTIFICATION_READ_MAX_AGE_DAYS).toISOString()}::timestamptz`;
  const today = todayUS(now);
  const N = notifications;
  return sql`${N.readAt} is not null and greatest(${N.createdAt}, ${N.readAt}) < ${cutoff}
    and not (${N.type} = 'tv_season_announced' and (
      coalesce(${N.payload}->>'date', '') >= ${today}
      or exists (select 1 from show_seasons s where s.show_id = ${N.tmdbId} and 'S' || s.season_number = ${N.dedupeKey} and s.air_date > ${today}::date)))`;
};

/** How many read notifications are over the limit right now (read-only). */
export async function countPrunableNotifications(db: SyncDb, now = new Date()): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(notifications).where(prunable(now));
  return r?.n ?? 0;
}

/**
 * Delete read notifications older than 90 days (GitHub-style retention): one statement per batch of 5,000 (at most `maxBatches` per run, the rest
 * waits for the next run). Nothing references `notifications` (the push outbox columns are on the row itself; no foreign keys point at it), so there
 * is nothing to cascade. Titles that were only referenced by them become deletable by the TMDB sweep. Returns how many were deleted. Never deletes unread rows.
 */
export async function pruneReadNotifications(db: SyncDb, now = new Date(), maxBatches = 20): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const batch = db.select({ id: notifications.id }).from(notifications).where(prunable(now)).limit(NOTIFICATION_BATCH);
    const gone = await db.delete(notifications).where(inArray(notifications.id, batch)).returning({ id: notifications.id });
    total += gone.length;
    if (gone.length < NOTIFICATION_BATCH) break;
  }
  return total;
}

/**
 * Streaming departures (`title_departures`, from the Streaming Availability API, not TMDB): a row is only useful until its day has passed, so rows whose
 * `leaving_on` is before today (New York) are deleted. Returns how many.
 */
export async function pruneDepartures(db: SyncDb, now = new Date()): Promise<number> {
  const gone = await db.delete(titleDepartures).where(sql`${titleDepartures.leavingOn} < ${todayUS(now)}::date`).returning({ id: titleDepartures.tmdbId });
  return gone.length;
}

/**
 * Per-country rows nobody collects any more: a country switched off in `src/lib/countries.ts` (`sync: false`) keeps its offers, links,
 * departures and `title_country` rows until this sweep (a sync only replaces the countries it reads, so it never clears them), and a
 * non-reference `title_country` row with nothing in it (not available / listed / in theaters, no date, nothing announced) says nothing a
 * page could use. Returns the rows deleted.
 */
export async function pruneCountries(db: SyncDb): Promise<{ offAvailability: number; offTitles: number; empty: number }> {
  const on = syncCountries();
  const count = async (q: PromiseLike<{ n?: unknown }[]>) => (await q).length;
  const offA = await count(db.delete(availability).where(notInArray(availability.country, on)).returning({ n: availability.movieId }));
  const offS = await count(db.delete(showAvailability).where(notInArray(showAvailability.country, on)).returning({ n: showAvailability.showId }));
  const offL = await count(db.delete(watchLinks).where(notInArray(watchLinks.country, on)).returning({ n: watchLinks.movieId }));
  await db.delete(titleDepartures).where(notInArray(titleDepartures.country, on));
  const offT = await count(db.delete(titleCountry).where(notInArray(titleCountry.country, on)).returning({ n: titleCountry.tmdbId }));
  const empty = await count(
    db
      .delete(titleCountry)
      .where(
        and(
          sql`${titleCountry.country} <> ${REFERENCE_COUNTRY}`,
          sql`not (${titleCountry.isAvailable} or ${titleCountry.isListed} or ${titleCountry.inTheaters})`,
          sql`coalesce(${titleCountry.theatricalDate}, ${titleCountry.digitalDate}, ${titleCountry.physicalDate}, ${titleCountry.firstReleaseDate}, ${titleCountry.homeReleaseDate}, ${titleCountry.upcomingTheatricalDate}, ${titleCountry.upcomingHomeDate}) is null`,
        ),
      )
      .returning({ n: titleCountry.tmdbId }),
  );
  return { offAvailability: offA + offS + offL, offTitles: offT, empty };
}

// ── doing it ────────────────────────────────────────────────────────────────
export interface KindSummary {
  refreshed: number;
  deleted: number;
  /** TMDB no longer has it: kept because somebody needs it, with its TMDB text cleared. */
  cleared: number;
  failed: number;
}
export interface RetentionSummary {
  movies: KindSummary;
  shows: KindSummary;
  collections: KindSummary;
  seasonCaches: KindSummary;
  /** Rows still over the limit after this run (all kinds). */
  remaining: number;
  elapsedMs: number;
}
const zero = (): KindSummary => ({ refreshed: 0, deleted: 0, cleared: 0, failed: 0 });

/** Run `fn` over `items`, `concurrency` at a time, until the deadline. Failures are counted and logged, never thrown. */
async function eachUntil<T>(items: T[], deadline: number, concurrency: number, fn: (item: T) => Promise<void>, onError: (item: T, err: unknown) => void) {
  for (let i = 0; i < items.length && Date.now() < deadline; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const res = await Promise.allSettled(chunk.map(fn));
    res.forEach((r, j) => r.status === "rejected" && onError(chunk[j], r.reason));
  }
}
const logFail = (kind: string) => (item: Stale, err: unknown) => console.error(`retention: ${kind} ${item.id} failed:`, err instanceof Error ? err.message : err);

export interface RetentionOpts {
  deadline: number;
  now?: Date;
  limit?: number;
  concurrency?: number;
  /** The normal per-row syncs (run.ts / tv.ts), injected so this file doesn't pull the whole pipeline in at load time. */
  syncMovie: (db: SyncDb, id: number) => Promise<void>;
  syncShow: (db: SyncDb, id: number) => Promise<void>;
  fetchCollection?: (db: SyncDb, id: number, now: Date) => Promise<CollectionRow | null>;
  refreshSeasons?: (db: SyncDb, showId: number, o: { now: Date; force: boolean }) => Promise<RefreshResult>;
}

/** Delete a stale movie unless it has become needed since it was selected (one statement, so a shelf added meanwhile wins). */
export async function deleteMovieIfUnneeded(db: SyncDb, id: number, now: Date): Promise<boolean> {
  const gone = await db.delete(movies).where(and(eq(movies.tmdbId, id), sql`${movieAge} < ${cutoffSql(now)}`, sql`not ${movieKept}`)).returning({ id: movies.tmdbId });
  return gone.length > 0;
}
export async function deleteShowIfUnneeded(db: SyncDb, id: number, now: Date): Promise<boolean> {
  const gone = await db.delete(shows).where(and(eq(shows.tmdbId, id), sql`${showAge} < ${cutoffSql(now)}`, sql`not ${showKept}`)).returning({ id: shows.tmdbId });
  return gone.length > 0;
}

/** A needed movie TMDB no longer has: clear what came from TMDB (not the title, the shelf still shows it) and mark it read. */
async function clearMovie(db: SyncDb, id: number, now: Date) {
  await db
    .update(movies)
    .set({ overview: null, posterPath: null, backdropPath: null, posterColor: null, posterPalette: null, trailerKey: null, detailsFetchedAt: now, updatedAt: now })
    .where(eq(movies.tmdbId, id));
}
async function clearShow(db: SyncDb, id: number, now: Date) {
  await db
    .update(shows)
    .set({ overview: null, tagline: null, posterPath: null, backdropPath: null, posterColor: null, posterPalette: null, trailerKey: null, recommendedIds: null, detailsFetchedAt: now, updatedAt: now })
    .where(eq(shows.tmdbId, id));
}

/**
 * One time-boxed pass: collections and season caches first (cheap), then shows, then movies (the biggest table gets the remaining time).
 * Safe to run any number of times a day; the state is the rows' own timestamps, so a cut-off run just continues next time.
 */
export async function runTmdbRetention(db: SyncDb, opts: RetentionOpts): Promise<RetentionSummary> {
  const t0 = Date.now();
  const now = opts.now ?? new Date();
  const limit = opts.limit ?? CFG.perRun;
  const conc = opts.concurrency ?? CFG.concurrency;
  const out: RetentionSummary = { movies: zero(), shows: zero(), collections: zero(), seasonCaches: zero(), remaining: 0, elapsedMs: 0 };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      console.error(`retention: ${name} failed:`, err instanceof Error ? err.message : err);
    }
  };

  await step("collections", async () => {
    const fetchCollection = opts.fetchCollection ?? fetchAndStoreCollection;
    await eachUntil(await staleCollections(db, now, limit), opts.deadline, conc, async (c) => {
      if (c.action === "delete") {
        await db.delete(collections).where(eq(collections.id, c.id));
        out.collections.deleted++;
      } else if (await fetchCollection(db, c.id, now)) out.collections.refreshed++;
      else {
        // TMDB doesn't know it any more: forget it (the movies keep their id; the page just shows no series).
        await db.update(movies).set({ collectionId: null }).where(eq(movies.collectionId, c.id));
        await db.delete(collections).where(eq(collections.id, c.id));
        out.collections.deleted++;
      }
    }, (c, e) => (out.collections.failed++, logFail("collection")(c, e)));
  });

  await step("season caches", async () => {
    const refresh = opts.refreshSeasons ?? ((d, id, o) => refreshShowSeasons(d, id, o));
    await eachUntil(await staleSeasonCaches(db, now, limit), opts.deadline, conc, async (c) => {
      const result: RefreshResult | "drop" = c.action === "refresh" ? await refresh(db, c.id, { now, force: true }) : "drop";
      if (result === "fetched") out.seasonCaches.refreshed++;
      else {
        // Not tracked, or TMDB / our shows table no longer has the show: drop the cache (watches and ratings are separate tables and stay).
        await db.delete(showEpisodes).where(eq(showEpisodes.showId, c.id));
        await db.delete(showSeasons).where(eq(showSeasons.showId, c.id));
        out.seasonCaches.deleted++;
      }
    }, (c, e) => (out.seasonCaches.failed++, logFail("season cache")(c, e)));
  });

  await step("shows", async () => {
    await eachUntil(await staleShows(db, now, limit), opts.deadline, conc, async (c) => {
      if (c.action === "refresh") {
        await opts.syncShow(db, c.id);
        const [row] = await db.select({ at: shows.detailsFetchedAt, listed: shows.isListed }).from(shows).where(eq(shows.tmdbId, c.id));
        if (row?.at && row.at > c.at) return void out.shows.refreshed++;
        // syncShow hides a show TMDB answers 404 for and leaves it otherwise untouched: a row still listed was not refreshed for another reason, so try again next run.
        if (row?.listed) throw new Error("not refreshed");
      }
      if (await deleteShowIfUnneeded(db, c.id, now)) return void out.shows.deleted++;
      await clearShow(db, c.id, now);
      out.shows.cleared++;
    }, (c, e) => (out.shows.failed++, logFail("show")(c, e)));
  });

  await step("movies", async () => {
    await eachUntil(await staleMovies(db, now, limit), opts.deadline, conc, async (c) => {
      if (c.action === "refresh") {
        await opts.syncMovie(db, c.id);
        const [row] = await db.select({ at: movies.detailsFetchedAt, listed: movies.isListed }).from(movies).where(eq(movies.tmdbId, c.id));
        if (row?.at && row.at > c.at) return void out.movies.refreshed++;
        // syncMovie hides a movie TMDB answers 404 for and leaves it otherwise untouched: a row still listed was not refreshed for another reason, so try again next run.
        if (row?.listed) throw new Error("not refreshed");
      }
      if (await deleteMovieIfUnneeded(db, c.id, now)) return void out.movies.deleted++;
      await clearMovie(db, c.id, now);
      out.movies.cleared++;
    }, (c, e) => (out.movies.failed++, logFail("movie")(c, e)));
  });

  const left = await retentionBacklog(db, now).catch(() => null);
  out.remaining = left ? Object.values(left).reduce((n, k) => n + k.refresh + k.delete, 0) : -1;
  out.elapsedMs = Date.now() - t0;
  return out;
}
