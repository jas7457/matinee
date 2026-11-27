import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import { getShowsByIds, type ShowItem } from "./shows-query";
import { countMyReviews } from "./tv-reviews";
import type { MediaType } from "./validation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userTitles: ut } = schema;

/**
 * The signed-in user's OWN ratings for the Library page (movies and shows, newest first); their reviews: `getMyReviews` in tv-reviews.ts. Every statement is scoped to
 * `userId` (the session user): nothing here ever reads anybody else's rows. Reviews of every visibility are returned (they're mine).
 */

export type MyRating = { mediaType: MediaType; movie?: MovieItem; show?: ShowItem; tmdbId: number; rating: number; ratedAt: Date };

/** How many ratings (titles) and reviews (every kind: movies, shows, seasons, episodes) I have; the reviews list itself is `getMyReviews` in tv-reviews.ts. */
export async function countMyRatingsAndReviews(db: Db, userId: string): Promise<{ ratings: number; reviews: number }> {
  const [[r], reviews] = await Promise.all([
    db.select({ ratings: sql<number>`count(*)::int` }).from(ut).where(and(eq(ut.userId, userId), isNotNull(ut.rating))),
    countMyReviews(db, userId),
  ]);
  return { ratings: r?.ratings ?? 0, reviews: reviews.all };
}

export async function getMyRatings(db: Db, userId: string, t: Thresholds, limit: number): Promise<MyRating[]> {
  const rows = await db
    .select({ id: ut.tmdbId, media: ut.mediaType, rating: ut.rating, ratedAt: ut.ratedAt })
    .from(ut)
    .where(and(eq(ut.userId, userId), isNotNull(ut.rating)))
    .orderBy(desc(ut.ratedAt), desc(ut.tmdbId))
    .limit(limit);
  const ids = (m: MediaType) => rows.filter((r) => r.media === m).map((r) => r.id);
  const [ms, ss] = await Promise.all([
    getMoviesByIds(db as never, ids("movie"), t, { includeUnlisted: true }),
    getShowsByIds(db as never, ids("tv"), t, { includeUnlisted: true }),
  ]);
  const movieBy = new Map(ms.map((m) => [m.tmdbId, m]));
  const showBy = new Map(ss.map((s) => [s.tmdbId, s]));
  return rows.flatMap((r): MyRating[] => {
    if (r.rating === null || !r.ratedAt) return [];
    if (r.media === "tv") {
      const show = showBy.get(r.id);
      return show ? [{ mediaType: "tv", show, tmdbId: r.id, rating: r.rating, ratedAt: r.ratedAt }] : [];
    }
    const movie = movieBy.get(r.id);
    return movie ? [{ mediaType: "movie", movie, tmdbId: r.id, rating: r.rating, ratedAt: r.ratedAt }] : [];
  });
}
