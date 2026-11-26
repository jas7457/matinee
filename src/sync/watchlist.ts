/**
 * Watchlist step of the daily sync: find out when movies on people's "want to watch" shelf start streaming and tell them.
 *
 *  1. refreshWatchlistMovies: saved movies that aren't available yet are re-fetched from TMDB (syncMovie), at most about once
 *     a day each, so they get a `movies` row with fresh availability even though they're not in our list.
 *  2. notifyNowStreaming: every saved movie that is available now, wasn't when the user saved it and hasn't been announced
 *     gets ONE `now_streaming` notification per user (and `user_titles.notified_at`). Safe to run any number of times.
 *  3. notifyNowInTheaters: every saved movie whose US theatrical date has arrived (opening day, or up to a week ago if a run was
 *     missed) and that the user saved BEFORE it opened gets ONE `now_in_theaters` notification. A separate type, so
 *     `notifications_unique` (user, type, media type, movie) keeps it to one per type and the movie can still send `now_streaming`
 *     later; `user_titles.notified_at` is only for "now streaming" and is not touched.
 */
import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { availability, movies, notifications, providers, services, userTitles, type NowInTheatersPayload, type NowStreamingPayload } from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import { enabledRows } from "../lib/notification-prefs";
import { SYNC_CONFIG as CFG } from "./config";
import type { SyncDb } from "./run";

/** Someone is waiting for it: on "want to watch", not streamable when added, not announced yet (movies only, for now). */
const WAITING = and(
  eq(userTitles.mediaType, "movie"),
  eq(userTitles.status, "want_to_watch"),
  eq(userTitles.availableAtAdd, false),
  isNull(userTitles.notifiedAt),
)!;

export const WATCHLIST_RECHECK_MS = 20 * 3_600_000;

/** Saved movies (that someone still waits for) which are not available as of our last look and are due for a re-check. */
export async function dueWatchlistMovies(db: SyncDb, now = new Date(), limit = 500): Promise<number[]> {
  const rows = await db
    .selectDistinct({ id: userTitles.tmdbId, checked: movies.detailsFetchedAt })
    .from(userTitles)
    .leftJoin(movies, eq(movies.tmdbId, userTitles.tmdbId))
    .where(
      and(
        WAITING,
        or(isNull(movies.tmdbId), eq(movies.isAvailable, false)),
        or(isNull(movies.detailsFetchedAt), lt(movies.detailsFetchedAt, new Date(now.getTime() - WATCHLIST_RECHECK_MS))),
      ),
    )
    .orderBy(sql`${movies.detailsFetchedAt} asc nulls first`, asc(userTitles.tmdbId))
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
    .select({ userId: userTitles.userId, tmdbId: userTitles.tmdbId, title: movies.title, posterPath: movies.posterPath })
    .from(userTitles)
    .innerJoin(movies, eq(movies.tmdbId, userTitles.tmdbId))
    .where(and(WAITING, eq(movies.isAvailable, true)));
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
  // Users who switched "Now streaming" off still have the title marked as announced (so switching it on later doesn't flood them), but get no notification.
  const wanted = await enabledRows(db, due, "now_streaming");
  const rows = wanted.map((d) => ({
    userId: d.userId,
    type: "now_streaming" as const,
    tmdbId: d.tmdbId,
    payload: { title: d.title, posterPath: d.posterPath, services: (servicesBy.get(d.tmdbId) ?? []).slice(0, 6) } satisfies NowStreamingPayload,
    createdAt: now,
  }));
  await db.transaction(async (tx) => {
    if (rows.length) await tx.insert(notifications).values(rows).onConflictDoNothing(); // one per user and movie, ever
    for (const d of due) {
      await tx
        .update(userTitles)
        .set({ notifiedAt: now })
        .where(and(eq(userTitles.userId, d.userId), eq(userTitles.mediaType, "movie"), eq(userTitles.tmdbId, d.tmdbId), WAITING));
    }
  });
  return wanted.length;
}

/** A missed daily run still announces an opening for this many days. */
export const IN_THEATERS_NOTIFY_DAYS = 7;

/** Create the "now in theaters" notifications for Want-to-watch movies whose US theatrical date has arrived. Returns how many were created. */
export async function notifyNowInTheaters(db: SyncDb, now = new Date()): Promise<number> {
  const today = todayUS(now);
  const due = await db
    .select({ userId: userTitles.userId, tmdbId: userTitles.tmdbId, title: movies.title, posterPath: movies.posterPath })
    .from(userTitles)
    .innerJoin(movies, eq(movies.tmdbId, userTitles.tmdbId))
    .where(
      and(
        eq(userTitles.mediaType, "movie"),
        eq(userTitles.status, "want_to_watch"),
        eq(movies.adult, false),
        lte(movies.usTheatricalDate, today),
        gte(movies.usTheatricalDate, addDays(today, -IN_THEATERS_NOTIFY_DAYS)),
        // Saved before opening day (adding a movie that is already in theaters needs no announcement).
        sql`(${userTitles.statusChangedAt} at time zone 'America/New_York')::date < ${movies.usTheatricalDate}`,
        // Day-and-date releases get the "now streaming" notification instead.
        eq(movies.isAvailable, false),
      ),
    );
  const wanted = await enabledRows(db, due, "now_in_theaters"); // the user's global toggle
  if (!wanted.length) return 0;
  const created = await db
    .insert(notifications)
    .values(
      wanted.map((d) => ({
        userId: d.userId,
        type: "now_in_theaters" as const,
        tmdbId: d.tmdbId,
        payload: { title: d.title, posterPath: d.posterPath } satisfies NowInTheatersPayload,
        createdAt: now,
      })),
    )
    .onConflictDoNothing() // one per user and movie, ever
    .returning({ id: notifications.id });
  return created.length;
}

export interface WatchlistSummary {
  checked: number;
  failed: number;
  notified: number;
  /** "Now in theaters" notifications created. */
  notifiedInTheaters: number;
}

export async function runWatchlistSync(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, opts: { deadline: number }): Promise<WatchlistSummary> {
  const { checked, failed } = await refreshWatchlistMovies(db, sync, opts.deadline);
  const notified = await notifyNowStreaming(db);
  const notifiedInTheaters = await notifyNowInTheaters(db);
  return { checked, failed, notified, notifiedInTheaters };
}
