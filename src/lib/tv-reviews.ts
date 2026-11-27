/**
 * Ratings and reviews of EPISODES and SEASONS, what other people see of them on a show page, and the unified review lists
 * (`getMyReviews`, `getVisibleReviewsForUser`: movies, shows, seasons and episodes in one list, for "My reviews" in the Library, profiles
 * and the activity feed). Server-side and session-free: every function takes the acting user's id from the session (never from input) and
 * scopes every statement to it; every read of someone else's words goes through the visibility rules of src/lib/social.ts:
 *   - a review is private (only the author), friends (accepted friends) or public (any signed-in user); a block either way hides everything;
 *   - a rating is shown with the author's `shelves_visibility` (as on movies), a review with its own visibility.
 * Text is validated and cleaned by zod (tv-validation.ts: plain text, NFC, no control / bidi characters, ≤ 5,000 chars) and only ever
 * rendered as React text. No spoiler protection (owner decision).
 */
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { PgColumn, PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { getShowSeasons, type ShowSeasonsData } from "../sync/tv-seasons";
import { todayUS } from "./format";
import { relationState, toRelation, type Person } from "./friends";
import { canSee, safeImage, visibleTo, type Relation, type Visibility } from "./social";
import type { ReviewWrite } from "./friend-review";
import { isAired } from "./tv-tracking";
import { markEpisode, TvError, type MarkResult } from "./tv-watch";
import { rateEpisodeInput, reviewEpisodeInput, reviewListInput, reviewSeasonInput, type REVIEW_KINDS } from "./tv-validation";

const { userEpisodeRatings: er, userSeasonReviews: sr, userSeasonRatings: sRate, userTitles: ut, userSettings, user, shows, movies, showEpisodes } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
type Deps = {
  now?: Date;
  getSeasons?: (db: Db, showId: number) => Promise<ShowSeasonsData>;
  /** Called once a review was saved or deleted (the actions use it to tell friends after the response). Errors are the callee's business. */
  afterWrite?: (w: ReviewWrite) => void | Promise<void>;
};
const defaultSeasons = (db: Db, showId: number) => getShowSeasons(db as never, showId, { tracked: true });

/* ───────────────────────── writing ───────────────────────── */

async function defaultVisibility(db: Db, userId: string): Promise<Visibility> {
  const [r] = await db.select({ v: userSettings.defaultReviewVisibility }).from(userSettings).where(eq(userSettings.userId, userId));
  return r?.v ?? "friends";
}

/**
 * Rate an episode (quarter stars 1..20) or clear the rating (null). **Rating also marks the episode watched** (the same rules as the check:
 * the episode must have aired, the show moves to Watching / Watched). Clearing the rating never unmarks it. A row with neither a rating
 * nor a review is removed.
 */
export async function rateEpisode(db: Db, userId: string, raw: unknown, deps: Deps = {}): Promise<{ rating: number | null; mark: MarkResult | null }> {
  const input = rateEpisodeInput.parse(raw);
  const now = deps.now ?? new Date();
  const where = and(eq(er.userId, userId), eq(er.showId, input.showId), eq(er.seasonNumber, input.season), eq(er.episodeNumber, input.episode));
  if (input.rating === null) {
    // A row with nothing left goes (first: the table refuses an empty row); otherwise only the rating is cleared.
    await db.delete(er).where(and(where, sql`${er.review} is null`));
    await db.update(er).set({ rating: null, ratedAt: null, updatedAt: now }).where(where);
    return { rating: null, mark: null };
  }
  // First the watch (it validates the episode and that it has aired), then the rating.
  const mark = await markEpisode(db, userId, { showId: input.showId, season: input.season, episode: input.episode, watched: true }, deps);
  await db
    .insert(er)
    .values({ userId, showId: input.showId, seasonNumber: input.season, episodeNumber: input.episode, rating: input.rating, ratedAt: now, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: [er.userId, er.showId, er.seasonNumber, er.episodeNumber], set: { rating: input.rating, ratedAt: now, updatedAt: now } });
  return { rating: input.rating, mark };
}

export type SavedReview = { review: string | null; visibility: Visibility };

/**
 * Write, edit or (empty text) delete the review of an episode. Writing one also marks the episode watched (you can't review what you
 * haven't seen). Visibility: the one given, else the review's own, else the user's default.
 */
export async function reviewEpisode(db: Db, userId: string, raw: unknown, deps: Deps = {}): Promise<SavedReview & { mark: MarkResult | null }> {
  const input = reviewEpisodeInput.parse(raw);
  const now = deps.now ?? new Date();
  const where = and(eq(er.userId, userId), eq(er.showId, input.showId), eq(er.seasonNumber, input.season), eq(er.episodeNumber, input.episode));
  const [row] = await db.select().from(er).where(where);
  const ref = { kind: "episode", tmdbId: input.showId, season: input.season, episode: input.episode } as const;
  const prev = row?.review ? { visibility: row.reviewVisibility, updatedAt: row.reviewUpdatedAt } : null;
  if (input.text === "") {
    await db.delete(er).where(and(where, sql`${er.rating} is null`));
    await db.update(er).set({ review: null, reviewCreatedAt: null, reviewUpdatedAt: null, updatedAt: now }).where(where);
    await deps.afterWrite?.({ ref, prev });
    return { review: null, visibility: row?.reviewVisibility ?? "friends", mark: null };
  }
  const mark = await markEpisode(db, userId, { showId: input.showId, season: input.season, episode: input.episode, watched: true }, deps);
  const visibility = input.visibility ?? (row?.review ? row.reviewVisibility : await defaultVisibility(db, userId));
  await db
    .insert(er)
    .values({ userId, showId: input.showId, seasonNumber: input.season, episodeNumber: input.episode, review: input.text, reviewVisibility: visibility, reviewCreatedAt: now, reviewUpdatedAt: now, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [er.userId, er.showId, er.seasonNumber, er.episodeNumber],
      set: { review: input.text, reviewVisibility: visibility, reviewCreatedAt: row?.reviewCreatedAt ?? now, reviewUpdatedAt: now, updatedAt: now },
    });
  await deps.afterWrite?.({ ref, prev });
  return { review: input.text, visibility, mark };
}

/** Write, edit or (empty text) delete the review of a season (only seasons with an aired episode). The stars are `rateSeason`'s. */
export async function reviewSeason(db: Db, userId: string, raw: unknown, deps: Deps = {}): Promise<SavedReview> {
  const input = reviewSeasonInput.parse(raw);
  const now = deps.now ?? new Date();
  const where = and(eq(sr.userId, userId), eq(sr.showId, input.showId), eq(sr.seasonNumber, input.season));
  const ref = { kind: "season", tmdbId: input.showId, season: input.season, episode: null } as const;
  if (input.text === "") {
    const [was] = await db.delete(sr).where(where).returning({ v: sr.reviewVisibility, at: sr.reviewUpdatedAt });
    await deps.afterWrite?.({ ref, prev: was ? { visibility: was.v, updatedAt: was.at } : null });
    return { review: null, visibility: was?.v ?? "friends" };
  }
  const data = await (deps.getSeasons ?? defaultSeasons)(db, input.showId);
  const today = todayUS(now);
  const season = data.seasons.find((s) => s.seasonNumber === input.season);
  const hasAired = data.episodes.some((e) => e.seasonNumber === input.season && isAired(e, today)) || (!!season && !data.episodes.some((e) => e.seasonNumber === input.season) && !!season.airDate && season.airDate <= today);
  if (!season || !hasAired) throw new TvError("That season hasn’t aired yet.");
  const [row] = await db.select().from(sr).where(where);
  const visibility = input.visibility ?? row?.reviewVisibility ?? (await defaultVisibility(db, userId));
  await db
    .insert(sr)
    .values({ userId, showId: input.showId, seasonNumber: input.season, review: input.text, reviewVisibility: visibility, reviewCreatedAt: now, reviewUpdatedAt: now })
    .onConflictDoUpdate({ target: [sr.userId, sr.showId, sr.seasonNumber], set: { review: input.text, reviewVisibility: visibility, reviewCreatedAt: row?.reviewCreatedAt ?? now, reviewUpdatedAt: now } });
  await deps.afterWrite?.({ ref, prev: row ? { visibility: row.reviewVisibility, updatedAt: row.reviewUpdatedAt } : null });
  return { review: input.text, visibility };
}

/* ───────────────────────── the viewer's own ───────────────────────── */

export type MyEpisodeTake = { rating: number | null; review: string | null; visibility: Visibility; reviewedAt: string | null };
export type MySeasonTake = { review: string | null; visibility: Visibility; reviewedAt: string | null };

/** The user's own ratings / reviews of the episodes of one season, by episode number. */
export async function getMyEpisodeTakes(db: Db, userId: string, showId: number, season: number): Promise<Record<number, MyEpisodeTake>> {
  const rows = await db.select().from(er).where(and(eq(er.userId, userId), eq(er.showId, showId), eq(er.seasonNumber, season)));
  return Object.fromEntries(rows.map((r) => [r.episodeNumber, { rating: r.rating, review: r.review, visibility: r.reviewVisibility, reviewedAt: r.reviewUpdatedAt?.toISOString() ?? null }]));
}

/** The user's own season reviews of a show, by season number. */
export async function getMySeasonTakes(db: Db, userId: string, showId: number): Promise<Record<number, MySeasonTake>> {
  const rows = await db.select().from(sr).where(and(eq(sr.userId, userId), eq(sr.showId, showId)));
  return Object.fromEntries(rows.map((r) => [r.seasonNumber, { review: r.review, visibility: r.reviewVisibility, reviewedAt: r.reviewUpdatedAt.toISOString() }]));
}

/* ───────────────────────── what others see ───────────────────────── */

/** SQL: `author` is an accepted friend of `viewer`. */
const friendOf = (viewer: string, author: unknown) => sql<boolean>`exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${viewer} and f.addressee_id = ${author}) or (f.addressee_id = ${viewer} and f.requester_id = ${author})))`;
/** SQL: either of the two blocked the other. */
const blockedWith = (viewer: string, author: unknown) => sql<boolean>`exists (select 1 from user_blocks b where (b.blocker_id = ${viewer} and b.blocked_id = ${author}) or (b.blocker_id = ${author} and b.blocked_id = ${viewer}))`;
/** SQL: a review of this visibility by this author may be read by this viewer (not themselves: their own is shown separately). */
const mayRead = (viewer: string, author: unknown, vis: unknown) => sql`(${author} <> ${viewer} and not ${blockedWith(viewer, author)} and (${vis} = 'public' or (${vis} = 'friends' and ${friendOf(viewer, author)})))`;

export type ReviewCount = { total: number; friends: number };

/** How many reviews the viewer may read per episode of one season, and how many of those are from friends. Signed out: nothing (public means signed-in). */
export async function getEpisodeReviewCounts(db: Db, viewerId: string | null, showId: number, season: number): Promise<Record<number, ReviewCount>> {
  if (!viewerId) return {};
  const rows = await db
    .select({ ep: er.episodeNumber, total: sql<number>`count(*)::int`, friends: sql<number>`(count(*) filter (where ${friendOf(viewerId, er.userId)}))::int` })
    .from(er)
    .innerJoin(userSettings, and(eq(userSettings.userId, er.userId), isNotNull(userSettings.handle)))
    .where(and(eq(er.showId, showId), eq(er.seasonNumber, season), isNotNull(er.review), mayRead(viewerId, er.userId, er.reviewVisibility)))
    .groupBy(er.episodeNumber);
  return Object.fromEntries(rows.map((r) => [r.ep, { total: r.total, friends: r.friends }]));
}

/** The same per season of a show (season reviews). */
export async function getSeasonReviewCounts(db: Db, viewerId: string | null, showId: number): Promise<Record<number, ReviewCount>> {
  if (!viewerId) return {};
  const rows = await db
    .select({ season: sr.seasonNumber, total: sql<number>`count(*)::int`, friends: sql<number>`(count(*) filter (where ${friendOf(viewerId, sr.userId)}))::int` })
    .from(sr)
    .innerJoin(userSettings, and(eq(userSettings.userId, sr.userId), isNotNull(userSettings.handle)))
    .where(and(eq(sr.showId, showId), mayRead(viewerId, sr.userId, sr.reviewVisibility)))
    .groupBy(sr.seasonNumber);
  return Object.fromEntries(rows.map((r) => [r.season, { total: r.total, friends: r.friends }]));
}

export type ReviewCard = { who: Person; friend: boolean; /** Only when the author lets this viewer see their ratings. */ rating: number | null; review: string; at: string };

type CardRow = { name: string; image: string | null; handle: string | null; shelvesVisibility: Visibility; friend: boolean; rating: number | null; review: string | null; at: Date | null };
const toCards = (rows: CardRow[]): ReviewCard[] =>
  rows.flatMap((r) =>
    r.review !== null && r.handle && r.at
      ? [{ who: { handle: r.handle, name: r.name, image: safeImage(r.image) }, friend: r.friend, rating: canSee(r.shelvesVisibility, r.friend ? "friend" : "none") ? r.rating : null, review: r.review, at: r.at.toISOString() }]
      : [],
  );

const CARDS_MAX = 50;

/** The reviews of one episode the viewer may read (friends' and public ones), friends first, then newest. Signed out: none. */
export async function getEpisodeReviews(db: Db, viewerId: string | null, showId: number, season: number, episode: number): Promise<ReviewCard[]> {
  if (!viewerId) return [];
  const friend = friendOf(viewerId, er.userId);
  const rows = await db
    .select({ name: user.name, image: user.image, handle: userSettings.handle, shelvesVisibility: userSettings.shelvesVisibility, friend, rating: er.rating, review: er.review, at: er.reviewUpdatedAt })
    .from(er)
    .innerJoin(user, eq(user.id, er.userId))
    .innerJoin(userSettings, and(eq(userSettings.userId, er.userId), isNotNull(userSettings.handle)))
    .where(and(eq(er.showId, showId), eq(er.seasonNumber, season), eq(er.episodeNumber, episode), isNotNull(er.review), mayRead(viewerId, er.userId, er.reviewVisibility)))
    .orderBy(desc(friend), desc(er.reviewUpdatedAt))
    .limit(CARDS_MAX);
  return toCards(rows);
}

/** The reviews of one season the viewer may read. */
export async function getSeasonReviews(db: Db, viewerId: string | null, showId: number, season: number): Promise<ReviewCard[]> {
  if (!viewerId) return [];
  const friend = friendOf(viewerId, sr.userId);
  const rows = await db
    .select({ name: user.name, image: user.image, handle: userSettings.handle, shelvesVisibility: userSettings.shelvesVisibility, friend, rating: sRate.rating, review: sr.review, at: sr.reviewUpdatedAt })
    .from(sr)
    .innerJoin(user, eq(user.id, sr.userId))
    .innerJoin(userSettings, and(eq(userSettings.userId, sr.userId), isNotNull(userSettings.handle)))
    .leftJoin(sRate, and(eq(sRate.userId, sr.userId), eq(sRate.showId, sr.showId), eq(sRate.seasonNumber, sr.seasonNumber)))
    .where(and(eq(sr.showId, showId), eq(sr.seasonNumber, season), mayRead(viewerId, sr.userId, sr.reviewVisibility)))
    .orderBy(desc(friend), desc(sr.reviewUpdatedAt))
    .limit(CARDS_MAX);
  return toCards(rows);
}

/** Friends' average rating of a season: shown when at least 2 friends rated it (and let their friends see ratings). Stars, one decimal. */
export const FRIENDS_AVERAGE_MIN = 2;
export async function getSeasonFriendAverages(db: Db, viewerId: string | null, showId: number): Promise<Record<number, { stars: number; count: number }>> {
  if (!viewerId) return {};
  const rows = await db
    .select({ season: sRate.seasonNumber, avg: sql<number>`avg(${sRate.rating})::float8`, n: sql<number>`count(*)::int` })
    .from(sRate)
    .innerJoin(userSettings, and(eq(userSettings.userId, sRate.userId), isNotNull(userSettings.handle), inArray(userSettings.shelvesVisibility, ["friends", "public"])))
    .where(and(eq(sRate.showId, showId), sql`${sRate.userId} <> ${viewerId}`, friendOf(viewerId, sRate.userId), sql`not ${blockedWith(viewerId, sRate.userId)}`))
    .groupBy(sRate.seasonNumber)
    .having(sql`count(*) >= ${FRIENDS_AVERAGE_MIN}`);
  return Object.fromEntries(rows.map((r) => [r.season, { stars: Math.round((r.avg / 4) * 10) / 10, count: r.n }]));
}

/* ───────────────────────── unified review lists ───────────────────────── */

export type ReviewKind = (typeof REVIEW_KINDS)[number];
export type ReviewItem = {
  kind: "movie" | "tv" | "season" | "episode";
  /** TMDB id of the movie or of the show. */
  tmdbId: number;
  season: number | null;
  episode: number | null;
  /** Movie title or show name. */
  title: string;
  /** "Season 2" / "S2 E5 · Episode name" for seasons and episodes, else null. */
  label: string | null;
  posterPath: string | null;
  /** Episodes: the episode's still (when TMDB has one). */
  stillPath: string | null;
  /** Quarter stars 1..20. */
  rating: number | null;
  review: string;
  visibility: Visibility;
  at: Date;
  /** Where it lives on the site (`/movie/1`, `/tv/2`, `/tv/2?season=2#seasons`). */
  href: string;
};
export const REVIEWS_PAGE = 20;

type Scope = { authorId: string; visibilities: Visibility[]; showRating: boolean };

const epLabel = (s: number, e: number, name: string | null) => `${s === 0 ? "Special" : `S${s}`} E${e}${name ? ` · ${name}` : ""}`;

/** One specific review (the notification step looks up the one that was just written). */
type Only = { tmdbId: number; season?: number | null; episode?: number | null };

async function reviewRows(db: Db, sc: Scope, kind: Exclude<ReviewKind, "all">, take: number, only?: Only): Promise<ReviewItem[]> {
  const rating = (r: number | null) => (sc.showRating ? r : null);
  if (kind === "movie" || kind === "tv") {
    const rows = await db
      .select({ id: ut.tmdbId, review: ut.review, rating: ut.rating, vis: ut.reviewVisibility, at: ut.reviewUpdatedAt, title: sql<string | null>`coalesce(${movies.title}, ${shows.name})`, posterPath: sql<string | null>`coalesce(${movies.posterPath}, ${shows.posterPath})` })
      .from(ut)
      .leftJoin(movies, and(eq(ut.mediaType, "movie"), eq(movies.tmdbId, ut.tmdbId)))
      .leftJoin(shows, and(eq(ut.mediaType, "tv"), eq(shows.tmdbId, ut.tmdbId)))
      .where(and(eq(ut.userId, sc.authorId), eq(ut.mediaType, kind), isNotNull(ut.review), inArray(ut.reviewVisibility, sc.visibilities), sql`coalesce(${movies.title}, ${shows.name}) is not null`, only ? eq(ut.tmdbId, only.tmdbId) : undefined))
      .orderBy(desc(ut.reviewUpdatedAt), desc(ut.tmdbId))
      .limit(take);
    return rows.flatMap((r) => (r.review !== null && r.at && r.title !== null ? [{ kind, tmdbId: r.id, season: null, episode: null, title: r.title, label: null, posterPath: r.posterPath, stillPath: null, rating: rating(r.rating), review: r.review, visibility: r.vis, at: r.at, href: `/${kind === "tv" ? "tv" : "movie"}/${r.id}` }] : []));
  }
  if (kind === "season") {
    const rows = await db
      .select({ id: sr.showId, season: sr.seasonNumber, review: sr.review, vis: sr.reviewVisibility, at: sr.reviewUpdatedAt, rating: sRate.rating, title: shows.name, posterPath: shows.posterPath })
      .from(sr)
      .innerJoin(shows, eq(shows.tmdbId, sr.showId))
      .leftJoin(sRate, and(eq(sRate.userId, sr.userId), eq(sRate.showId, sr.showId), eq(sRate.seasonNumber, sr.seasonNumber)))
      .where(and(eq(sr.userId, sc.authorId), inArray(sr.reviewVisibility, sc.visibilities), only ? and(eq(sr.showId, only.tmdbId), eq(sr.seasonNumber, only.season ?? -1)) : undefined))
      .orderBy(desc(sr.reviewUpdatedAt), desc(sr.showId), desc(sr.seasonNumber))
      .limit(take);
    return rows.map((r) => ({ kind, tmdbId: r.id, season: r.season, episode: null, title: r.title, label: `Season ${r.season}`, posterPath: r.posterPath, stillPath: null, rating: rating(r.rating), review: r.review, visibility: r.vis, at: r.at, href: `/tv/${r.id}?season=${r.season}#seasons` }));
  }
  const rows = await db
    .select({ id: er.showId, season: er.seasonNumber, episode: er.episodeNumber, review: er.review, vis: er.reviewVisibility, at: er.reviewUpdatedAt, rating: er.rating, title: shows.name, posterPath: shows.posterPath, epName: showEpisodes.name, still: showEpisodes.stillPath })
    .from(er)
    .innerJoin(shows, eq(shows.tmdbId, er.showId))
    .leftJoin(showEpisodes, and(eq(showEpisodes.showId, er.showId), eq(showEpisodes.seasonNumber, er.seasonNumber), eq(showEpisodes.episodeNumber, er.episodeNumber)))
    .where(and(eq(er.userId, sc.authorId), isNotNull(er.review), inArray(er.reviewVisibility, sc.visibilities), only ? and(eq(er.showId, only.tmdbId), eq(er.seasonNumber, only.season ?? -1), eq(er.episodeNumber, only.episode ?? -1)) : undefined))
    .orderBy(desc(er.reviewUpdatedAt), desc(er.showId), desc(er.seasonNumber), desc(er.episodeNumber))
    .limit(take);
  return rows.flatMap((r) => (r.review !== null && r.at ? [{ kind, tmdbId: r.id, season: r.season, episode: r.episode, title: r.title, label: epLabel(r.season, r.episode, r.epName), posterPath: r.posterPath, stillPath: r.still, rating: rating(r.rating), review: r.review, visibility: r.vis, at: r.at, href: `/tv/${r.id}?season=${r.season}#seasons` }] : []));
}

async function listReviews(db: Db, sc: Scope, raw: unknown): Promise<{ items: ReviewItem[]; hasMore: boolean }> {
  const { kind, page } = reviewListInput.parse(raw ?? {});
  const take = page * REVIEWS_PAGE + 1;
  const kinds = kind === "all" ? (["movie", "tv", "season", "episode"] as const) : ([kind] as const);
  const all = (await Promise.all(kinds.map((k) => reviewRows(db, sc, k, take)))).flat();
  all.sort((a, b) => b.at.getTime() - a.at.getTime() || a.href.localeCompare(b.href));
  const from = (page - 1) * REVIEWS_PAGE;
  return { items: all.slice(from, from + REVIEWS_PAGE), hasMore: all.length > from + REVIEWS_PAGE };
}

/**
 * **My reviews** (Library): every review the user wrote — movies, shows, seasons, episodes — newest first, all visibilities, with the star
 * rating that goes with it (a season's stars, an episode's, the title's). `kind` filters (`all` default), `page` starts at 1 (20 per page).
 * Only reviews: a rating without text isn't listed (use the shelves' Ratings tab for those). Session user only: the caller passes the session id.
 */
export async function getMyReviews(db: Db, userId: string, opts: { kind?: ReviewKind; page?: number } = {}) {
  return listReviews(db, { authorId: userId, visibilities: ["private", "friends", "public"], showRating: true }, opts);
}

/** What `viewerId` may read of `authorId`'s reviews: null when either blocked the other. */
async function visibleScope(db: Db, viewerId: string, authorId: string): Promise<Scope | null> {
  if (viewerId !== authorId) {
    const [blocked] = await db.select({ n: sql<number>`1` }).from(schema.userBlocks).where(sql`(${schema.userBlocks.blockerId} = ${viewerId} and ${schema.userBlocks.blockedId} = ${authorId}) or (${schema.userBlocks.blockerId} = ${authorId} and ${schema.userBlocks.blockedId} = ${viewerId})`).limit(1);
    if (blocked) return null;
  }
  const rel: Relation = toRelation(await relationState(db, viewerId, authorId));
  const [s] = await db.select({ v: userSettings.shelvesVisibility }).from(userSettings).where(eq(userSettings.userId, authorId));
  return { authorId, visibilities: visibleTo(rel), showRating: canSee(s?.v ?? "friends", rel) };
}

/**
 * Someone else's reviews as `viewerId` may read them (profiles, the activity feed): the same list, filtered by each review's visibility
 * against the viewer's relation to the author (friends: friends + public; anyone else signed in: public only; blocked either way: nothing;
 * the author themself: everything). A rating shows only when the author's `shelves_visibility` lets this viewer see ratings.
 */
export async function getVisibleReviewsForUser(db: Db, viewerId: string, authorId: string, opts: { kind?: ReviewKind; page?: number } = {}) {
  const sc = await visibleScope(db, viewerId, authorId);
  if (!sc) return { items: [] as ReviewItem[], hasMore: false };
  return listReviews(db, sc, opts);
}

export type ReviewKindCounts = Record<ReviewKind, number>;
const NO_COUNTS: ReviewKindCounts = { all: 0, movie: 0, tv: 0, season: 0, episode: 0 };

async function countReviews(db: Db, sc: Scope): Promise<ReviewKindCounts> {
  const vis = (c: PgColumn) => inArray(c, sc.visibilities);
  const one = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const cnt = sql<number>`count(*)::int`;
  const [movie, tv, season, episode] = await Promise.all([
    one(db.select({ n: cnt }).from(ut).innerJoin(movies, eq(movies.tmdbId, ut.tmdbId)).where(and(eq(ut.userId, sc.authorId), eq(ut.mediaType, "movie"), isNotNull(ut.review), vis(ut.reviewVisibility)))),
    one(db.select({ n: cnt }).from(ut).innerJoin(shows, eq(shows.tmdbId, ut.tmdbId)).where(and(eq(ut.userId, sc.authorId), eq(ut.mediaType, "tv"), isNotNull(ut.review), vis(ut.reviewVisibility)))),
    one(db.select({ n: cnt }).from(sr).innerJoin(shows, eq(shows.tmdbId, sr.showId)).where(and(eq(sr.userId, sc.authorId), vis(sr.reviewVisibility)))),
    one(db.select({ n: cnt }).from(er).innerJoin(shows, eq(shows.tmdbId, er.showId)).where(and(eq(er.userId, sc.authorId), isNotNull(er.review), vis(er.reviewVisibility)))),
  ]);
  return { all: movie + tv + season + episode, movie, tv, season, episode };
}

/** How many reviews of each kind the user wrote (for the filter pills of "My reviews"). */
export async function countMyReviews(db: Db, userId: string): Promise<ReviewKindCounts> {
  return countReviews(db, { authorId: userId, visibilities: ["private", "friends", "public"], showRating: true });
}

/** The same counts for what `viewerId` may read of `authorId` (a profile's Reviews tab). */
export async function countVisibleReviews(db: Db, viewerId: string, authorId: string): Promise<ReviewKindCounts> {
  const sc = await visibleScope(db, viewerId, authorId);
  return sc ? countReviews(db, sc) : NO_COUNTS;
}

export type ReviewRef = { kind: ReviewItem["kind"]; tmdbId: number; season?: number | null; episode?: number | null };

/** One review of the author by its key, with every visibility (the notification step decides who may know). Null when it doesn't exist. */
export async function getReviewItem(db: Db, authorId: string, ref: ReviewRef): Promise<ReviewItem | null> {
  const [item] = await reviewRows(db, { authorId, visibilities: ["private", "friends", "public"], showRating: true }, ref.kind, 1, { tmdbId: ref.tmdbId, season: ref.season ?? null, episode: ref.episode ?? null });
  return item ?? null;
}
