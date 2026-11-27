import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import { getShowsByIds, type ShowItem } from "./shows-query";
import type { ReviewVisibility } from "../db/schema";
import type { MediaType } from "./validation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userTitles: ut, movies, shows } = schema;

/**
 * The signed-in user's OWN ratings and reviews for the Library page (movies and shows, newest first). Every statement is scoped to
 * `userId` (the session user): nothing here ever reads anybody else's rows. Reviews of every visibility are returned (they're mine).
 */

export type MyRating = { mediaType: MediaType; movie?: MovieItem; show?: ShowItem; tmdbId: number; rating: number; ratedAt: Date };

export async function countMyRatingsAndReviews(db: Db, userId: string): Promise<{ ratings: number; reviews: number }> {
  const [r] = await db
    .select({ ratings: sql<number>`count(*) filter (where ${ut.rating} is not null)::int`, reviews: sql<number>`count(*) filter (where ${ut.review} is not null)::int` })
    .from(ut)
    .where(eq(ut.userId, userId));
  return { ratings: r?.ratings ?? 0, reviews: r?.reviews ?? 0 };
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

export type MyReview = { mediaType: MediaType; tmdbId: number; title: string; posterPath: string | null; review: string; rating: number | null; visibility: ReviewVisibility; at: Date };

export async function getMyReviews(db: Db, userId: string, limit: number): Promise<MyReview[]> {
  const rows = await db
    .select({
      id: ut.tmdbId,
      media: ut.mediaType,
      review: ut.review,
      rating: ut.rating,
      visibility: ut.reviewVisibility,
      at: ut.reviewUpdatedAt,
      title: sql<string | null>`coalesce(${movies.title}, ${shows.name})`,
      posterPath: sql<string | null>`coalesce(${movies.posterPath}, ${shows.posterPath})`,
    })
    .from(ut)
    .leftJoin(movies, and(eq(ut.mediaType, "movie"), eq(movies.tmdbId, ut.tmdbId)))
    .leftJoin(shows, and(eq(ut.mediaType, "tv"), eq(shows.tmdbId, ut.tmdbId)))
    .where(and(eq(ut.userId, userId), isNotNull(ut.review), inArray(ut.mediaType, ["movie", "tv"]), sql`coalesce(${movies.title}, ${shows.name}) is not null`))
    .orderBy(desc(ut.reviewUpdatedAt), desc(ut.tmdbId))
    .limit(limit);
  return rows.flatMap((r) => (r.review !== null && r.at && r.title !== null ? [{ mediaType: r.media, tmdbId: r.id, title: r.title, posterPath: r.posterPath, review: r.review, rating: r.rating, visibility: r.visibility, at: r.at }] : []));
}
