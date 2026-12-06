/**
 * Work the movie page does for a movie the daily sync doesn't cover: fetch it from TMDB on first view (syncMovie), and look its
 * scores up on MDBList once. The MDBList part has its own small daily budget, counted in the same `mdblist_usage` sync_state
 * row the daily sync uses, so page views can never use up the 1,000 calls/day.
 */
import { movieHomeAnywhere, movieUpcomingAheadAnywhere } from "./country-sql";
import { eq, sql } from "drizzle-orm";
import { collections, movies, ratings, syncState } from "../db/schema";
import { COLLECTION_REFRESH_DAYS, fetchAndStoreCollection, type CollectionRow } from "./collections";
import { fetchSingle, MdbListRateLimitError, mergeRatings, parseRatings } from "../lib/mdblist";
import { relist, syncMovie, type SyncDb } from "./run";
import { todayUS } from "../lib/format";
import { nextRefreshAt } from "./logic";


/** Most MDBList calls page views may spend per UTC day. */
export const PAGEVIEW_DAILY_BUDGET = 120;
/** Page views stop when the day's total (sync + page views) reaches this, leaving the rest for the daily sync. */
export const PAGEVIEW_SHARED_CEILING = 800;

const utcToday = () => new Date().toISOString().slice(0, 10);

/**
 * Atomically add one to a per-day counter in sync_state, unless it already reached `limit` today.
 * Same `{ date, count }` shape as the sync's `mdblist_usage`; a new day starts again at 1.
 */
export async function bumpDailyCounter(db: SyncDb, key: string, limit: number, today = utcToday()): Promise<boolean> {
  const rows = await db
    .insert(syncState)
    .values({ key, value: { date: today, count: 1 } })
    .onConflictDoUpdate({
      target: syncState.key,
      set: {
        value: sql`case when ${syncState.value}->>'date' = ${today}
          then jsonb_build_object('date', ${today}::text, 'count', (${syncState.value}->>'count')::int + 1)
          else jsonb_build_object('date', ${today}::text, 'count', 1) end`,
        updatedAt: new Date(),
      },
      setWhere: sql`${syncState.value}->>'date' is distinct from ${today} or coalesce((${syncState.value}->>'count')::int, 0) < ${limit}`,
    })
    .returning({ key: syncState.key });
  return rows.length > 0;
}

/** Reserve one MDBList call for a page view: within the page-view budget and below the shared ceiling for the day. */
export async function reservePageViewCall(db: SyncDb, today = utcToday()): Promise<boolean> {
  if (!(await bumpDailyCounter(db, "mdblist_pageviews", PAGEVIEW_DAILY_BUDGET, today))) return false;
  return bumpDailyCounter(db, "mdblist_usage", PAGEVIEW_SHARED_CEILING, today);
}

/** Most movies page views may fetch from TMDB per UTC day, in total (every visitor together). Beyond it, unknown movies show a "try later" page. */
export const NEW_MOVIES_DAILY_BUDGET = 400;
const MISSING_TTL_MS = 10 * 60_000;
const missing = new Map<number, number>();

/** Run `fn` unless one with the same key is already running in this server instance (concurrent views of one movie do the work once). */
const inFlight = new Set<string>();
export async function runOnce(key: string, fn: () => Promise<void>): Promise<void> {
  if (inFlight.has(key)) return;
  inFlight.add(key);
  try {
    await fn();
  } finally {
    inFlight.delete(key);
  }
}

export type EnsureResult = "ok" | "missing" | "budget";

/**
 * The movie's row exists in `movies`, fetching it from TMDB first when we've never seen it. "missing": TMDB doesn't know the id
 * (remembered for a few minutes, so repeated hits on a bad id don't reach TMDB); "budget": the day's global cap on fetches is spent.
 */
export async function ensureMovieBudgeted(db: SyncDb, id: number, fetchMovie: (db: SyncDb, id: number) => Promise<void> = syncMovie): Promise<EnsureResult> {
  const has = async () => (await db.select({ id: movies.tmdbId }).from(movies).where(eq(movies.tmdbId, id))).length > 0;
  if (await has()) return "ok";
  const until = missing.get(id);
  if (until && until > Date.now()) return "missing";
  if (!(await bumpDailyCounter(db, "ondemand_movies", NEW_MOVIES_DAILY_BUDGET))) return "budget";
  await fetchMovie(db, id);
  if (await has()) return "ok";
  missing.set(id, Date.now() + MISSING_TTL_MS);
  if (missing.size > 2000) missing.delete(missing.keys().next().value!);
  return "missing";
}

export type OnDemandRatings = "fetched" | "budget" | "failed";

/** One MDBList lookup for a movie whose scores we lack or that is due a refresh; stores them like the daily sync does. */
export async function fetchRatingsOnDemand(db: SyncDb, id: number, opts: { reserve?: () => Promise<boolean>; lookup?: typeof fetchSingle } = {}): Promise<OnDemandRatings> {
  const reserve = opts.reserve ?? (() => reservePageViewCall(db));
  if (!(await reserve())) return "budget";
  let item;
  try {
    item = await (opts.lookup ?? fetchSingle)(id);
  } catch (err) {
    if (!(err instanceof MdbListRateLimitError)) console.error(`on-demand ratings failed for ${id}:`, err instanceof Error ? err.message : err);
    return "failed";
  }
  const [m] = await db
    .select({ home: movieHomeAnywhere, upcoming: sql<boolean>`coalesce(${movies.upcomingTheatricalDate} > ${todayUS()} or ${movies.upcomingHomeDate} > ${todayUS()} or ${movieUpcomingAheadAnywhere(todayUS())}, false)` })
    .from(movies)
    .where(eq(movies.tmdbId, id));
  if (!m) return "failed";
  const now = new Date();
  // Unknown to MDBList: an empty fetch (a row, so we don't ask again until the next refresh). Blank values never replace what we have.
  const [old] = await db.select().from(ratings).where(eq(ratings.movieId, id));
  const merged = mergeRatings(old, parseRatings(item?.ratings));
  const row = { ...merged, fetchedAt: now, nextRefreshAt: nextRefreshAt(m.home, now, undefined, false, m.upcoming, merged) };
  await db.insert(ratings).values({ movieId: id, ...row }).onConflictDoUpdate({ target: ratings.movieId, set: row });
  if (typeof item?.released_digital === "string" && /^\d{4}-\d{2}-\d{2}/.test(item.released_digital)) {
    await db.update(movies).set({ mdblistDigitalDate: item.released_digital.slice(0, 10) }).where(eq(movies.tmdbId, id));
  }
  await relist(db, [id]);
  return "fetched";
}

/** Do the ratings need a (first or refreshed) lookup? */
export function ratingsWanted(r: { fetchedAt: Date | null; nextRefreshAt: Date | null }, now = new Date()): boolean {
  return !r.fetchedAt || !r.nextRefreshAt || r.nextRefreshAt <= now;
}

/** Movies that aren't streaming (so the daily sync skips them) get their TMDB details refreshed on view when older than a day. */
export function detailsStale(m: { isAvailable: boolean; detailsFetchedAt: Date | null }, now = new Date()): boolean {
  return !m.isAvailable && (!m.detailsFetchedAt || now.getTime() - m.detailsFetchedAt.getTime() > 24 * 3_600_000);
}

/** Most collections page views may fetch from TMDB per UTC day (first views only: a stored collection is refreshed weekly). */
export const COLLECTION_PAGEVIEW_BUDGET = 300;
const noCollection = new Map<number, number>();

/**
 * The stored collection for a movie page: fetched now when we've never stored it (within a small daily budget, 404s remembered for
 * 10 minutes); one stored over a week ago is returned as is with `stale: true` (the caller refreshes it after the response).
 * Null when it can't be had (unknown, budget spent, TMDB down): the page just hides the series.
 */
export async function ensureCollection(db: SyncDb, id: number, now = new Date()): Promise<{ row: CollectionRow | null; stale: boolean }> {
  const [row] = await db.select().from(collections).where(eq(collections.id, id));
  if (row) return { row, stale: now.getTime() - row.fetchedAt.getTime() > COLLECTION_REFRESH_DAYS * 86_400_000 };
  const until = noCollection.get(id);
  if (until && until > Date.now()) return { row: null, stale: false };
  if (!(await bumpDailyCounter(db, "ondemand_collections", COLLECTION_PAGEVIEW_BUDGET))) return { row: null, stale: false };
  try {
    const got = await fetchAndStoreCollection(db, id, now);
    if (!got) {
      noCollection.set(id, Date.now() + MISSING_TTL_MS);
      if (noCollection.size > 2000) noCollection.delete(noCollection.keys().next().value!);
    }
    return { row: got, stale: false };
  } catch (err) {
    console.error(`collection ${id} fetch failed:`, err instanceof Error ? err.message : err);
    return { row: null, stale: false };
  }
}
