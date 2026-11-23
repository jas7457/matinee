import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";

const { movies, watchlist } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

export const validMovieId = (id: unknown): id is number => typeof id === "number" && Number.isInteger(id) && id > 0 && id < 100_000_000;

/**
 * Save a movie for a user. Works for ANY TMDB movie id: if we don't know the movie yet, `fetchMovie` (the sync's per-movie
 * fetch) stores it first, so we know its title and whether it can already be watched at home. Idempotent: saving twice keeps
 * the first `added_at`. Returns whether it was already streamable (then there is nothing to notify about later).
 */
export async function addToWatchlist(db: Db, userId: string, tmdbId: number, fetchMovie: (id: number) => Promise<void>): Promise<{ availableAtAdd: boolean }> {
  if (!validMovieId(tmdbId)) throw new Error("Invalid movie");
  let [m] = await db.select({ isAvailable: movies.isAvailable }).from(movies).where(eq(movies.tmdbId, tmdbId));
  if (!m) {
    await fetchMovie(tmdbId);
    [m] = await db.select({ isAvailable: movies.isAvailable }).from(movies).where(eq(movies.tmdbId, tmdbId));
    if (!m) throw new Error("Movie not found");
  }
  const [row] = await db
    .insert(watchlist)
    .values({ userId, tmdbId, availableAtAdd: m.isAvailable })
    .onConflictDoNothing()
    .returning({ availableAtAdd: watchlist.availableAtAdd });
  if (row) return row;
  const [existing] = await db.select({ availableAtAdd: watchlist.availableAtAdd }).from(watchlist).where(and(eq(watchlist.userId, userId), eq(watchlist.tmdbId, tmdbId)));
  return { availableAtAdd: existing?.availableAtAdd ?? m.isAvailable };
}

/** Idempotent: removing something that isn't saved does nothing. */
export async function removeFromWatchlist(db: Db, userId: string, tmdbId: number): Promise<void> {
  await db.delete(watchlist).where(and(eq(watchlist.userId, userId), eq(watchlist.tmdbId, tmdbId)));
}

/** Which of these movies the user has saved (all of them when `ids` is omitted). */
export async function savedIds(db: Db, userId: string, ids?: number[]): Promise<Set<number>> {
  if (ids && ids.length === 0) return new Set();
  const rows = await db
    .select({ id: watchlist.tmdbId })
    .from(watchlist)
    .where(and(eq(watchlist.userId, userId), ids ? inArray(watchlist.tmdbId, ids) : undefined));
  return new Set(rows.map((r) => r.id));
}

export type WatchlistEntry = {
  movie: MovieItem;
  addedAt: Date;
  /** It became available after it was saved (the daily sync noticed and notified). */
  nowStreaming: boolean;
};

/** The user's saved movies, newest first. */
export async function getWatchlist(db: Db, userId: string, t: Thresholds): Promise<WatchlistEntry[]> {
  const rows = await db
    .select({ tmdbId: watchlist.tmdbId, addedAt: watchlist.addedAt, availableAtAdd: watchlist.availableAtAdd, notifiedAt: watchlist.notifiedAt })
    .from(watchlist)
    .where(eq(watchlist.userId, userId))
    .orderBy(desc(watchlist.addedAt), desc(watchlist.tmdbId));
  const items = new Map((await getMoviesByIds(db as never, rows.map((r) => r.tmdbId), t, { includeUnlisted: true })).map((m) => [m.tmdbId, m]));
  return rows.flatMap((r) => {
    const movie = items.get(r.tmdbId);
    return movie ? [{ movie, addedAt: r.addedAt, nowStreaming: !r.availableAtAdd && r.notifiedAt !== null && movie.where.length > 0 }] : [];
  });
}
