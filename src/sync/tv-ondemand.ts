/**
 * Work the TV pages do for a show the daily sync doesn't cover: fetch it from TMDB on first view (`syncShow`), and look its scores up on
 * MDBList once. Same budgets and counters as movies (`bumpDailyCounter`, the shared `mdblist_usage` row), so page views can never use up
 * the day's MDBList calls; new shows have their own daily cap.
 */
import { eq, sql } from "drizzle-orm";
import { shows } from "../db/schema";
import { fetchSingle, MdbListRateLimitError, parseRatings } from "../lib/mdblist";
import { SYNC_CONFIG } from "./config";
import { mergeAndUpsertRatings } from "./ratings-store";
import { showListedAnywhere } from "./country-sql";
import { bumpDailyCounter, reservePageViewCall, type EnsureResult } from "./ondemand";
import type { SyncDb } from "./run";
import { nextShowRefreshAt } from "./tv-logic";
import { relistShows, syncShow } from "./tv";

/** Most new shows page views may fetch from TMDB per UTC day, in total (every visitor together). */
export const NEW_SHOWS_DAILY_BUDGET = SYNC_CONFIG.tv.onDemandDailyBudget;
/** Unknown ids are remembered this long, so repeated hits on a bad id don't reach TMDB. */
const MISSING_TTL_MS = 10 * 60_000;
const missing = new Map<number, number>();

/**
 * The show's row exists in `shows`, fetching it from TMDB first when we've never seen it. "missing": TMDB doesn't know the id (remembered
 * for 10 minutes); "budget": the day's global cap on fetches is spent. Only *listed* when it passes the catalog rules (so the lists don't change).
 */
export async function ensureShowBudgeted(db: SyncDb, id: number, fetchShow: (db: SyncDb, id: number) => Promise<void> = syncShow): Promise<EnsureResult> {
  const has = async () => (await db.select({ id: shows.tmdbId }).from(shows).where(eq(shows.tmdbId, id))).length > 0;
  if (await has()) return "ok";
  const until = missing.get(id);
  if (until && until > Date.now()) return "missing";
  if (!(await bumpDailyCounter(db, "ondemand_shows", NEW_SHOWS_DAILY_BUDGET))) return "budget";
  await fetchShow(db, id);
  if (await has()) return "ok";
  missing.set(id, Date.now() + MISSING_TTL_MS);
  if (missing.size > 2000) missing.delete(missing.keys().next().value!);
  return "missing";
}

export type OnDemandShowRatings = "fetched" | "budget" | "failed";

/** One MDBList lookup for a show whose scores we lack or that is due a refresh; stores them like the daily sync does. Never blocks a page: call it after the response. */
export async function fetchShowRatingsOnDemand(db: SyncDb, id: number, opts: { reserve?: () => Promise<boolean>; lookup?: typeof fetchSingle } = {}): Promise<OnDemandShowRatings> {
  const reserve = opts.reserve ?? (() => reservePageViewCall(db));
  if (!(await reserve())) return "budget";
  let item;
  try {
    item = await (opts.lookup ?? fetchSingle)(id, "show");
  } catch (err) {
    if (!(err instanceof MdbListRateLimitError)) console.error(`on-demand show ratings failed for ${id}:`, err instanceof Error ? err.message : err);
    return "failed";
  }
  const [s] = await db
    .select({ listed: sql<boolean>`coalesce(${shows.isListed} or ${showListedAnywhere}, false)`, status: shows.status, lastAirDate: shows.lastAirDate, latestSeasonAirDate: shows.latestSeasonAirDate, nextSeasonAirDate: shows.nextSeasonAirDate, nextEpisodeAirDate: shows.nextEpisodeAirDate })
    .from(shows)
    .where(eq(shows.tmdbId, id));
  if (!s) return "failed";
  const now = new Date();
  // Unknown to MDBList: an empty fetch (a row, so we don't ask again until the next refresh). Blank scores never replace stored ones.
  await mergeAndUpsertRatings(db, "show", [{ id, parsed: parseRatings(item?.ratings) }], now, (_id, merged, rtBlankRuns) =>
    nextShowRefreshAt(s, now, undefined, { ...merged, listed: s.listed, rtBlankRuns }),
  );
  await relistShows(db, [id], now);
  return "fetched";
}

/** Do the show's ratings need a (first or refreshed) lookup? */
export function showRatingsWanted(r: { fetchedAt: Date | null; nextRefreshAt: Date | null } | null | undefined, now = new Date()): boolean {
  return !r || !r.fetchedAt || !r.nextRefreshAt || r.nextRefreshAt <= now;
}

/** A show that isn't available (so the daily sync only refreshes it by tier when listed) has its TMDB details refreshed on view when older than a day. */
export function showDetailsStale(s: { isAvailable: boolean; isListed: boolean; detailsFetchedAt: Date | null }, now = new Date()): boolean {
  return !s.isAvailable && !s.isListed && (!s.detailsFetchedAt || now.getTime() - s.detailsFetchedAt.getTime() > 24 * 3_600_000);
}
