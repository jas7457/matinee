import { and, asc, desc, eq, inArray, isNotNull, notExists, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { findVisiblePerson, relationState, relationStates, toRelation, type Person, type RelState } from "./friends";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import type { Shelf } from "./shelves";
import { showAsMovie } from "./show-as-movie";
import { getShowsByIds, type ShowItem } from "./shows-query";
import type { MediaType } from "./validation";
import { canSee, canSeeFriends, canSeeMutual, safeImage, visibleEntry, visibleTo, type Relation, type Visibility } from "./social";
import { shelfCounts } from "./titles";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userTitles: ut, user, userSettings, friendships: fs, userBlocks, movies, shows } = schema;

/**
 * Reads of OTHER people's shelves, ratings and reviews. Each function takes the viewer's id (from the session) and works out the
 * viewer's relation to the owner and the owner's visibility settings itself; callers never decide what is visible.
 */

export type ProfileView = Person & {
  id: string;
  relation: RelState;
  /** The viewer may see this person's shelves and ratings. */
  shelvesVisible: boolean;
  /** The viewer may see this person's friends list (their `friends_visibility`). */
  friendsVisible: boolean;
  /** "N mutual friends" may be shown (not when they keep the list to themselves). */
  mutualVisible: boolean;
};

/** The profile of @handle as seen by `viewerId`; null if there's no such person or either of you blocked the other (the page is a 404). */
export async function getProfile(db: Db, viewerId: string, handleRaw: unknown): Promise<ProfileView | null> {
  const p = await findVisiblePerson(db, viewerId, handleRaw);
  if (!p) return null;
  const [[settings], relation] = await Promise.all([
    db.select({ v: userSettings.shelvesVisibility, f: userSettings.friendsVisibility }).from(userSettings).where(eq(userSettings.userId, p.id)),
    relationState(db, viewerId, p.id),
  ]);
  const rel = toRelation(relation);
  const friendsVis = settings?.f ?? "friends";
  return { id: p.id, handle: p.handle, name: p.name, image: p.image, relation, shelvesVisible: canSee(settings?.v ?? "friends", rel), friendsVisible: canSeeFriends(friendsVis, rel), mutualVisible: canSeeMutual(friendsVis, rel) };
}

export const FRIENDS_PAGE = 50;
export const FRIENDS_MAX = 1000;

export type ProfileFriend = Person & { mutual: boolean; state: RelState };
export type ProfileFriends = {
  /** Friends of theirs the viewer may see (never the viewer, never anyone blocked either way). Null when the list is hidden from the viewer. */
  total: number | null;
  /** How many of those are also my friends. Null on my own profile or when not allowed to show it. */
  mutual: number | null;
  people: ProfileFriend[];
  hasMore: boolean;
};

/**
 * The friends of `profile` as seen by `viewerId`: mutual friends first, then by name. Authorized here from the profile's
 * `friendsVisible`; the viewer and anyone blocked by / blocking the viewer are filtered out in SQL. Each person carries MY
 * relation to them (for the Add friend / Requested / Accept buttons). Handles and names only; no ids or emails leave this function.
 */
export async function getProfileFriends(db: Db, viewerId: string, profile: ProfileView, limit = FRIENDS_PAGE): Promise<ProfileFriends> {
  const owner = profile.id;
  const other = sql<string>`case when ${fs.requesterId} = ${owner} then ${fs.addresseeId} else ${fs.requesterId} end`;
  const isMutual = sql<boolean>`exists (select 1 from friendships mine where mine.status = 'accepted' and ((mine.requester_id = ${viewerId} and mine.addressee_id = ${user.id}) or (mine.addressee_id = ${viewerId} and mine.requester_id = ${user.id})))`;
  const where = and(
    eq(fs.status, "accepted"),
    or(eq(fs.requesterId, owner), eq(fs.addresseeId, owner)),
    sql`${user.id} <> ${viewerId}`,
    isNotNull(userSettings.handle),
    notExists(
      db
        .select({ x: sql`1` })
        .from(userBlocks)
        .where(or(and(eq(userBlocks.blockerId, viewerId), eq(userBlocks.blockedId, user.id)), and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedId, viewerId)))),
    ),
  );
  const base = () => db.select({ n: sql<number>`count(*)::int`, m: sql<number>`(count(*) filter (where ${isMutual}))::int` }).from(fs).innerJoin(user, sql`${user.id} = ${other}`).innerJoin(userSettings, eq(userSettings.userId, user.id)).where(where);
  const [counts] = await base();
  const total = counts?.n ?? 0;
  const mutual = profile.mutualVisible ? (counts?.m ?? 0) : null;
  if (!profile.friendsVisible) return { total: null, mutual, people: [], hasMore: false };
  const cap = Math.min(FRIENDS_MAX, Math.max(1, Math.floor(limit)));
  const rows = await db
    .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle, mutual: isMutual })
    .from(fs)
    .innerJoin(user, sql`${user.id} = ${other}`)
    .innerJoin(userSettings, eq(userSettings.userId, user.id))
    .where(where)
    .orderBy(desc(isMutual), asc(sql`lower(${user.name})`), asc(userSettings.handle))
    .limit(cap);
  const states = await relationStates(db, viewerId, rows.map((r) => r.id));
  const people = rows.map((r): ProfileFriend => ({ handle: r.handle!, name: r.name, image: safeImage(r.image), mutual: profile.relation !== "self" && r.mutual, state: states.get(r.id) ?? "none" }));
  return { total, mutual: profile.relation === "self" ? null : mutual, people, hasMore: total > rows.length };
}

export type ProfileCounts = { shelves: Record<Shelf, number>; ratings: number; reviews: number };

/** Counts of what the viewer may see: shelves and ratings only when the shelves are visible; reviews by each review's visibility. */
export async function getProfileCounts(db: Db, viewerId: string, profile: ProfileView, media: MediaType = "movie"): Promise<ProfileCounts> {
  const rel = toRelation(profile.relation);
  const [reviews] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ut)
    .where(and(eq(ut.userId, profile.id), eq(ut.mediaType, media), isNotNull(ut.review), inArray(ut.reviewVisibility, visibleTo(rel))));
  if (!profile.shelvesVisible) return { shelves: { want_to_watch: 0, watching: 0, watched: 0, stopped: 0 }, ratings: 0, reviews: reviews?.n ?? 0 };
  const [shelves, [rated]] = await Promise.all([
    shelfCounts(db, profile.id, media),
    db.select({ n: sql<number>`count(*)::int` }).from(ut).where(and(eq(ut.userId, profile.id), eq(ut.mediaType, media), isNotNull(ut.rating))),
  ]);
  return { shelves, ratings: rated?.n ?? 0, reviews: reviews?.n ?? 0 };
}

/** `movie` is always set (a show in movie shape, for code that works on both); `show` is the real item of a TV show. */
export type RatedEntry = { movie: MovieItem; show?: ShowItem; rating: number; ratedAt: Date };

/** Their rated movies (or shows), newest rating first. Caller has checked `profile.shelvesVisible`. */
export async function getProfileRatings(db: Db, profile: ProfileView, t: Thresholds, media: MediaType = "movie"): Promise<RatedEntry[]> {
  if (!profile.shelvesVisible) return [];
  const rows = await db
    .select({ id: ut.tmdbId, rating: ut.rating, ratedAt: ut.ratedAt })
    .from(ut)
    .where(and(eq(ut.userId, profile.id), eq(ut.mediaType, media), isNotNull(ut.rating)))
    .orderBy(desc(ut.ratedAt), desc(ut.tmdbId))
    .limit(200);
  const ids = rows.map((r) => r.id);
  if (media === "tv") {
    const items = new Map((await getShowsByIds(db as never, ids, t, { includeUnlisted: true })).map((m) => [m.tmdbId, m]));
    return rows.flatMap((r) => {
      const show = items.get(r.id);
      return show && r.rating !== null && r.ratedAt ? [{ movie: showAsMovie(show), show, rating: r.rating, ratedAt: r.ratedAt }] : [];
    });
  }
  const items = new Map((await getMoviesByIds(db as never, ids, t, { includeUnlisted: true })).map((m) => [m.tmdbId, m]));
  return rows.flatMap((r) => {
    const movie = items.get(r.id);
    return movie && r.rating !== null && r.ratedAt ? [{ movie, rating: r.rating, ratedAt: r.ratedAt }] : [];
  });
}

export type ReviewEntry = { tmdbId: number; mediaType: MediaType; title: string; posterPath: string | null; review: string; rating: number | null; visibility: Visibility; at: Date };

/** Their reviews that the viewer may read (private: only the owner; friends: friends; public: everyone), newest first. */
export async function getProfileReviews(db: Db, profile: ProfileView, media: MediaType = "movie"): Promise<ReviewEntry[]> {
  const rel = toRelation(profile.relation);
  const rows = await db
    .select({
      id: ut.tmdbId,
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
    .where(and(eq(ut.userId, profile.id), eq(ut.mediaType, media), isNotNull(ut.review), inArray(ut.reviewVisibility, visibleTo(rel)), sql`coalesce(${movies.title}, ${shows.name}) is not null`))
    .orderBy(desc(ut.reviewUpdatedAt), desc(ut.tmdbId))
    .limit(100);
  return rows.flatMap((r) =>
    r.review !== null && r.at && r.title !== null
      ? [{ tmdbId: r.id, mediaType: media, title: r.title, posterPath: r.posterPath, review: r.review, rating: profile.shelvesVisible ? r.rating : null, visibility: r.visibility, at: r.at }]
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
  /** A friend's show gets the same entries as a movie (links to /tv/<id>). */
  mediaType: MediaType;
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
      mediaType: ut.mediaType,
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
      title: sql<string | null>`coalesce(${movies.title}, ${shows.name})`,
      posterPath: sql<string | null>`coalesce(${movies.posterPath}, ${shows.posterPath})`,
      eventMs: sql<number>`(extract(epoch from ${eventAt}) * 1000)::float8`,
    })
    .from(ut)
    .innerJoin(fs, and(eq(fs.status, "accepted"), or(and(eq(fs.requesterId, me), eq(fs.addresseeId, ut.userId)), and(eq(fs.addresseeId, me), eq(fs.requesterId, ut.userId)))))
    .innerJoin(user, eq(user.id, ut.userId))
    .innerJoin(userSettings, eq(userSettings.userId, ut.userId))
    .leftJoin(movies, and(eq(ut.mediaType, "movie"), eq(movies.tmdbId, ut.tmdbId)))
    .leftJoin(shows, and(eq(ut.mediaType, "tv"), eq(shows.tmdbId, ut.tmdbId)))
    .where(and(isNotNull(userSettings.handle), sql`coalesce(${movies.title}, ${shows.name}) is not null`, sql`${eventAt} >= ${since}::timestamptz`))
    .orderBy(desc(eventAt), ut.userId, ut.mediaType, ut.tmdbId)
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
      mediaType: r.mediaType,
      title: r.title ?? "",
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
export async function getFriendsOnTitle(db: Db, me: string, tmdbId: number, mediaType: "movie" | "tv" = "movie"): Promise<{ entries: FriendOnTitle[]; average: { stars: number; count: number } | null }> {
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
    .where(and(eq(ut.mediaType, mediaType), eq(ut.tmdbId, tmdbId), isNotNull(userSettings.handle)))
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
