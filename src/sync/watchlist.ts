/**
 * Watchlist step of the daily sync: find out when saved movies start streaming and tell the people who saved them.
 *
 *  1. refreshWatchlistMovies: saved movies that aren't available yet are re-fetched from TMDB (syncMovie), at most about once
 *     a day each, so they get a `movies` row with fresh availability even though they're not in our list.
 *  2. notifyNowStreaming: every saved movie that is available now, wasn't when the user saved it and hasn't been announced
 *     gets ONE `now_streaming` notification per user (and `watchlist.notified_at`). Safe to run any number of times.
 */
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { availability, movies, notifications, providers, services, watchlist, type NowStreamingPayload } from "../db/schema";
import { SYNC_CONFIG as CFG } from "./config";
import type { SyncDb } from "./run";

export const WATCHLIST_RECHECK_MS = 20 * 3_600_000;

/** Saved movies (that someone still waits for) which are not available as of our last look and are due for a re-check. */
export async function dueWatchlistMovies(db: SyncDb, now = new Date(), limit = 500): Promise<number[]> {
  const rows = await db
    .selectDistinct({ id: watchlist.tmdbId, checked: movies.detailsFetchedAt })
    .from(watchlist)
    .leftJoin(movies, eq(movies.tmdbId, watchlist.tmdbId))
    .where(
      and(
        eq(watchlist.availableAtAdd, false),
        isNull(watchlist.notifiedAt),
        or(isNull(movies.tmdbId), eq(movies.isAvailable, false)),
        or(isNull(movies.detailsFetchedAt), lt(movies.detailsFetchedAt, new Date(now.getTime() - WATCHLIST_RECHECK_MS))),
      ),
    )
    .orderBy(sql`${movies.detailsFetchedAt} asc nulls first`, asc(watchlist.tmdbId))
    .limit(limit);
  return rows.map((r) => r.id);
}

/** Re-fetch due movies until the deadline. `sync` is syncMovie (injected so this file doesn't depend on run.ts at runtime). */
export async function refreshWatchlistMovies(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, deadline: number): Promise<{ checked: number; failed: number }> {
  const ids = await dueWatchlistMovies(db);
  let checked = 0;
  let failed = 0;
  for (let i = 0; i < ids.length && Date.now() < deadline; i += CFG.detailsConcurrency) {
    const chunk = ids.slice(i, i + CFG.detailsConcurrency);
    const results = await Promise.allSettled(chunk.map((id) => sync(db, id)));
    results.forEach((r, j) => {
      if (r.status === "fulfilled") checked++;
      else {
        failed++;
        console.error(`watchlist check failed for ${chunk[j]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
  }
  return { checked, failed };
}

/** Create the notifications. Returns how many were created. */
export async function notifyNowStreaming(db: SyncDb): Promise<number> {
  const due = await db
    .select({ userId: watchlist.userId, tmdbId: watchlist.tmdbId, title: movies.title, posterPath: movies.posterPath })
    .from(watchlist)
    .innerJoin(movies, eq(movies.tmdbId, watchlist.tmdbId))
    .where(and(eq(watchlist.availableAtAdd, false), isNull(watchlist.notifiedAt), eq(movies.isAvailable, true)));
  if (!due.length) return 0;

  // Where it can be watched: subscription / free first, then rent / buy.
  const ids = [...new Set(due.map((d) => d.tmdbId))];
  const offers = await db
    .select({ movieId: availability.movieId, type: availability.type, name: sql<string>`coalesce(${services.name}, ${providers.name})`, order: sql<number>`coalesce(${services.sortOrder}, 1000)` })
    .from(availability)
    .innerJoin(providers, eq(providers.id, availability.providerId))
    .leftJoin(services, eq(services.key, providers.serviceKey))
    .where(inArray(availability.movieId, ids));
  const rank = (t: string) => (t === "flatrate" ? 0 : t === "free" || t === "ads" ? 1 : t === "rent" ? 2 : 3);
  const servicesBy = new Map<number, string[]>();
  for (const o of [...offers].sort((a, b) => rank(a.type) - rank(b.type) || a.order - b.order || a.name.localeCompare(b.name))) {
    const list = servicesBy.get(o.movieId) ?? servicesBy.set(o.movieId, []).get(o.movieId)!;
    if (!list.includes(o.name)) list.push(o.name);
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(notifications)
      .values(
        due.map((d) => ({
          userId: d.userId,
          type: "now_streaming" as const,
          tmdbId: d.tmdbId,
          payload: { title: d.title, posterPath: d.posterPath, services: (servicesBy.get(d.tmdbId) ?? []).slice(0, 6) } satisfies NowStreamingPayload,
          createdAt: now,
        })),
      )
      .onConflictDoNothing(); // one per user and movie, ever
    for (const d of due) {
      await tx
        .update(watchlist)
        .set({ notifiedAt: now })
        .where(and(eq(watchlist.userId, d.userId), eq(watchlist.tmdbId, d.tmdbId), isNull(watchlist.notifiedAt)));
    }
  });
  return due.length;
}

export interface WatchlistSummary {
  checked: number;
  failed: number;
  notified: number;
}

export async function runWatchlistSync(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, opts: { deadline: number }): Promise<WatchlistSummary> {
  const { checked, failed } = await refreshWatchlistMovies(db, sync, opts.deadline);
  const notified = await notifyNowStreaming(db);
  return { checked, failed, notified };
}
