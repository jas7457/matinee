import { and, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { findVisiblePerson, relationState, toRelation, type Person, type RelState } from "./friends";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import type { Shelf } from "./shelves";
import { canSee, safeImage, visibleEntry, visibleTo, type Relation, type Visibility } from "./social";
import { shelfCounts } from "./titles";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userTitles: ut, user, userSettings, friendships: fs, movies } = schema;

/**
 * Reads of OTHER people's shelves, ratings and reviews. Each function takes the viewer's id (from the session) and works out the
 * viewer's relation to the owner and the owner's visibility settings itself; callers never decide what is visible.
 */

export type ProfileView = Person & {
  id: string;
  relation: RelState;
  /** The viewer may see this person's shelves and ratings. */
  shelvesVisible: boolean;
};

/** The profile of @handle as seen by `viewerId`; null if there's no such person or either of you blocked the other (the page is a 404). */
export async function getProfile(db: Db, viewerId: string, handleRaw: unknown): Promise<ProfileView | null> {
  const p = await findVisiblePerson(db, viewerId, handleRaw);
  if (!p) return null;
  const [[settings], relation] = await Promise.all([
    db.select({ v: userSettings.shelvesVisibility }).from(userSettings).where(eq(userSettings.userId, p.id)),
    relationState(db, viewerId, p.id),
  ]);
  return { id: p.id, handle: p.handle, name: p.name, image: p.image, relation, shelvesVisible: canSee(settings?.v ?? "friends", toRelation(relation)) };
}

export type ProfileCounts = { shelves: Record<Shelf, number>; ratings: number; reviews: number };

/** Counts of what the viewer may see: shelves and ratings only when the shelves are visible; reviews by each review's visibility. */
export async function getProfileCounts(db: Db, viewerId: string, profile: ProfileView): Promise<ProfileCounts> {
  const rel = toRelation(profile.relation);
  const [reviews] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ut)
    .where(and(eq(ut.userId, profile.id), eq(ut.mediaType, "movie"), isNotNull(ut.review), inArray(ut.reviewVisibility, visibleTo(rel))));
  if (!profile.shelvesVisible) return { shelves: { want_to_watch: 0, watching: 0, watched: 0 }, ratings: 0, reviews: reviews?.n ?? 0 };
  const [shelves, [rated]] = await Promise.all([
    shelfCounts(db, profile.id),
    db.select({ n: sql<number>`count(*)::int` }).from(ut).where(and(eq(ut.userId, profile.id), eq(ut.mediaType, "movie"), isNotNull(ut.rating))),
  ]);
  return { shelves, ratings: rated?.n ?? 0, reviews: reviews?.n ?? 0 };
}

export type RatedEntry = { movie: MovieItem; rating: number; ratedAt: Date };

/** Their rated movies, newest rating first. Caller has checked `profile.shelvesVisible`. */
export async function getProfileRatings(db: Db, profile: ProfileView, t: Thresholds): Promise<RatedEntry[]> {
  if (!profile.shelvesVisible) return [];
  const rows = await db
    .select({ id: ut.tmdbId, rating: ut.rating, ratedAt: ut.ratedAt })
    .from(ut)
    .where(and(eq(ut.userId, profile.id), eq(ut.mediaType, "movie"), isNotNull(ut.rating)))
    .orderBy(desc(ut.ratedAt), desc(ut.tmdbId))
    .limit(200);
  const items = new Map((await getMoviesByIds(db as never, rows.map((r) => r.id), t, { includeUnlisted: true })).map((m) => [m.tmdbId, m]));
  return rows.flatMap((r) => {
    const movie = items.get(r.id);
    return movie && r.rating !== null && r.ratedAt ? [{ movie, rating: r.rating, ratedAt: r.ratedAt }] : [];
  });
}

export type ReviewEntry = { tmdbId: number; title: string; posterPath: string | null; review: string; rating: number | null; visibility: Visibility; at: Date };

/** Their reviews that the viewer may read (private: only the owner; friends: friends; public: everyone), newest first. */
export async function getProfileReviews(db: Db, profile: ProfileView): Promise<ReviewEntry[]> {
  const rel = toRelation(profile.relation);
  const rows = await db
    .select({ id: ut.tmdbId, review: ut.review, rating: ut.rating, visibility: ut.reviewVisibility, at: ut.reviewUpdatedAt, title: movies.title, posterPath: movies.posterPath })
    .from(ut)
    .innerJoin(movies, eq(movies.tmdbId, ut.tmdbId))
    .where(and(eq(ut.userId, profile.id), eq(ut.mediaType, "movie"), isNotNull(ut.review), inArray(ut.reviewVisibility, visibleTo(rel))))
    .orderBy(desc(ut.reviewUpdatedAt), desc(ut.tmdbId))
    .limit(100);
  return rows.flatMap((r) =>
    r.review !== null && r.at
      ? [{ tmdbId: r.id, title: r.title, posterPath: r.posterPath, review: r.review, rating: profile.shelvesVisible ? r.rating : null, visibility: r.visibility, at: r.at }]
      : [],
  );
}

/* ───────── activity feed ───────── */

export const ACTIVITY_DAYS = 30;
export const ACTIVITY_PAGE = 20;

export type ActivityKind = "shelf" | "rating" | "review";
export type ActivityItem = {
  who: Person;
  kind: ActivityKind;
  tmdbId: number;
  title: string;
  posterPath: string | null;
  /** Their shelf now; only when their shelves are visible to me. */
  status: Shelf | null;
  /** Quarter stars; only when visible to me. */
  rating: number | null;
  /** The review text (shown cut short by the page); only when visible to me. */
  review: string | null;
  at: Date;
};

/**
 * What my friends did in the last 30 days, newest first: one entry per (friend, movie) with its latest change among shelf move,
 * rating and review. Only what I may see: shelf moves and ratings need their shelves visible to friends or everyone; a review
 * needs its own visibility to be friends or public. Never anyone who isn't my friend. `page` starts at 1.
 */
export async function getActivity(db: Db, me: string, page = 1, now = new Date()): Promise<{ items: ActivityItem[]; hasMore: boolean }> {
  const since = new Date(now.getTime() - ACTIVITY_DAYS * 86_400_000).toISOString();
  const shelvesOk = sql`${userSettings.shelvesVisibility} in ('friends','public')`;
  const reviewOk = sql`(${ut.review} is not null and ${ut.reviewVisibility} in ('friends','public'))`;
  const eventAt = sql`greatest(case when ${shelvesOk} then ${ut.statusChangedAt} end, case when ${shelvesOk} then ${ut.ratedAt} end, case when ${reviewOk} then ${ut.reviewUpdatedAt} end)`;
  const offset = (Math.max(1, Math.floor(page)) - 1) * ACTIVITY_PAGE;

  const rows = await db
    .select({
      userId: ut.userId,
      tmdbId: ut.tmdbId,
      status: ut.status,
      statusChangedAt: ut.statusChangedAt,
      rating: ut.rating,
      ratedAt: ut.ratedAt,
      review: ut.review,
      reviewVisibility: ut.reviewVisibility,
      reviewUpdatedAt: ut.reviewUpdatedAt,
      shelvesVisibility: userSettings.shelvesVisibility,
      name: user.name,
      image: user.image,
      handle: userSettings.handle,
      title: movies.title,
      posterPath: movies.posterPath,
      eventMs: sql<number>`(extract(epoch from ${eventAt}) * 1000)::float8`,
    })
    .from(ut)
    .innerJoin(fs, and(eq(fs.status, "accepted"), or(and(eq(fs.requesterId, me), eq(fs.addresseeId, ut.userId)), and(eq(fs.addresseeId, me), eq(fs.requesterId, ut.userId)))))
    .innerJoin(user, eq(user.id, ut.userId))
    .innerJoin(userSettings, eq(userSettings.userId, ut.userId))
    .innerJoin(movies, eq(movies.tmdbId, ut.tmdbId))
    .where(and(eq(ut.mediaType, "movie"), isNotNull(userSettings.handle), sql`${eventAt} >= ${since}::timestamptz`))
    .orderBy(desc(eventAt), ut.userId, ut.tmdbId)
    .limit(ACTIVITY_PAGE + 1)
    .offset(offset);

  const items = rows.slice(0, ACTIVITY_PAGE).map((r): ActivityItem => {
    const shelf = canSee(r.shelvesVisibility, "friend");
    const review = r.review !== null && canSee(r.reviewVisibility, "friend") ? r.review : null;
    const at = Number(r.eventMs);
    // Moving to Watched, rating and reviewing within a minute of each other is one event: the most telling one names it.
    const near = (d: Date | null) => d !== null && at - d.getTime() < 60_000;
    const kind: ActivityKind = review !== null && near(r.reviewUpdatedAt) ? "review" : shelf && near(r.ratedAt) ? "rating" : "shelf";
    return {
      who: { handle: r.handle!, name: r.name, image: safeImage(r.image) },
      kind,
      tmdbId: r.tmdbId,
      title: r.title,
      posterPath: r.posterPath,
      status: shelf ? r.status : null,
      rating: shelf ? r.rating : null,
      review: kind === "review" ? review : null,
      at: new Date(at),
    };
  });
  return { items, hasMore: rows.length > ACTIVITY_PAGE };
}

/* ───────── friends on a movie page ───────── */

export type FriendOnTitle = Person & { status: Shelf | null; rating: number | null; review: string | null; reviewAt: Date | null };

/**
 * My friends' entries for one movie (shelf, rating, review), each field only if I may see it, and "Friends' average" when at
 * least 2 friends' ratings are visible. Empty when I have no friends or none of them has it.
 */
export async function getFriendsOnTitle(db: Db, me: string, tmdbId: number): Promise<{ entries: FriendOnTitle[]; average: { stars: number; count: number } | null }> {
  const rows = await db
    .select({
      status: ut.status,
      rating: ut.rating,
      review: ut.review,
      reviewVisibility: ut.reviewVisibility,
      reviewUpdatedAt: ut.reviewUpdatedAt,
      statusChangedAt: ut.statusChangedAt,
      shelvesVisibility: userSettings.shelvesVisibility,
      name: user.name,
      image: user.image,
      handle: userSettings.handle,
    })
    .from(ut)
    .innerJoin(fs, and(eq(fs.status, "accepted"), or(and(eq(fs.requesterId, me), eq(fs.addresseeId, ut.userId)), and(eq(fs.addresseeId, me), eq(fs.requesterId, ut.userId)))))
    .innerJoin(user, eq(user.id, ut.userId))
    .innerJoin(userSettings, eq(userSettings.userId, ut.userId))
    .where(and(eq(ut.mediaType, "movie"), eq(ut.tmdbId, tmdbId), isNotNull(userSettings.handle)))
    .orderBy(desc(ut.statusChangedAt))
    .limit(100);
  const entries: FriendOnTitle[] = [];
  const ratings: number[] = [];
  for (const r of rows) {
    const v = visibleEntry(r, r.shelvesVisibility, "friend");
    if (!v) continue;
    if (v.rating !== null) ratings.push(v.rating);
    entries.push({ handle: r.handle!, name: r.name, image: safeImage(r.image), status: v.shelf ? r.status : null, rating: v.rating, review: v.review, reviewAt: v.review !== null ? r.reviewUpdatedAt : null });
  }
  const average = ratings.length >= 2 ? { stars: Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length / 4) * 10) / 10, count: ratings.length } : null;
  return { entries, average };
}

export type { Relation };
