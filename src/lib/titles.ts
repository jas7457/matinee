import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import type { Shelf } from "./shelves";
import { getShowsByIds, type ShowItem } from "./shows-query";
import type { ReviewWrite } from "./friend-review";
import { rateInput, removeInput, reviewInput, setStatusInput, type MediaType } from "./validation";

const { movies, shows, userTitles, userNotInterested } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
/** Fetches a title we've never seen (movie: `syncMovie`, tv: `syncShow`) so it has a row. */
type FetchMovie = (tmdbId: number, mediaType: MediaType) => Promise<void>;

/**
 * Everything here acts on `userId` ONLY: the caller passes the id of the signed-in user (from the session, never from the
 * request body), every statement is scoped `where user_id = userId`, and so one user can never read or change another's
 * shelves, ratings or reviews. All input goes through the zod schemas in validation.ts first; all SQL is parameterized.
 */

/** The title's row (fetching it from TMDB first if we've never seen it), for "is it streamable right now". Adult titles don't exist for us. */
async function knownMovie(db: Db, tmdbId: number, fetchMovie: FetchMovie, mediaType: MediaType = "movie"): Promise<{ isAvailable: boolean }> {
  const find = async () =>
    mediaType === "tv"
      ? (await db.select({ isAvailable: shows.isAvailable, adult: shows.adult }).from(shows).where(eq(shows.tmdbId, tmdbId)))[0]
      : (await db.select({ isAvailable: movies.isAvailable, adult: movies.adult }).from(movies).where(eq(movies.tmdbId, tmdbId)))[0];
  let m = await find();
  if (!m) {
    await fetchMovie(tmdbId, mediaType);
    m = await find();
  }
  if (!m || m.adult) throw new Error(mediaType === "tv" ? "Show not found" : "Movie not found");
  return m;
}

async function existing(db: Db, userId: string, mediaType: MediaType, tmdbId: number) {
  const [r] = await db
    .select()
    .from(userTitles)
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), eq(userTitles.tmdbId, tmdbId)));
  return r;
}

/** Put a title on a shelf (or move it). Idempotent; the first `added_at` is kept. */
export async function setStatus(db: Db, userId: string, raw: unknown, fetchMovie: FetchMovie, now = new Date()): Promise<void> {
  const { tmdbId, mediaType, status } = setStatusInput.parse(raw);
  const row = await existing(db, userId, mediaType, tmdbId);
  // Validates the title (and fetches it) before anything is written, so an unknown title changes nothing.
  const m = row && status !== "want_to_watch" ? { isAvailable: row.availableAtAdd } : await knownMovie(db, tmdbId, fetchMovie, mediaType);
  await db.transaction(async (tx) => {
    if (!row) {
      await tx
        .insert(userTitles)
        .values({ userId, mediaType, tmdbId, status, addedAt: now, statusChangedAt: now, watchedAt: status === "watched" ? now : null, availableAtAdd: m.isAvailable })
        .onConflictDoNothing();
    } else if (row.status !== status) {
      await tx
        .update(userTitles)
        .set({
          status,
          statusChangedAt: now,
          watchedAt: status === "watched" ? now : null,
          // Back on "want to watch": it only counts as news if it isn't streamable now.
          ...(status === "want_to_watch" ? { availableAtAdd: m.isAvailable, notifiedAt: null } : {}),
          updatedAt: now,
        })
        .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), eq(userTitles.tmdbId, tmdbId)));
    }
    // Wanting to watch it again means it is no longer "Not interested" (after the shelf write, in the same transaction).
    if (status === "want_to_watch") {
      await tx.delete(userNotInterested).where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, mediaType), eq(userNotInterested.tmdbId, tmdbId)));
    }
  });
}

/** Take a title off every shelf. Also deletes its rating and review. Idempotent. */
export async function removeTitle(db: Db, userId: string, raw: unknown): Promise<void> {
  const { tmdbId, mediaType } = removeInput.parse(raw);
  await db.delete(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), eq(userTitles.tmdbId, tmdbId)));
}

/** Rate (quarter stars 1..20) or clear the rating (null). Rating a title that isn't shelved puts it on "watched". */
export async function setRating(db: Db, userId: string, raw: unknown, fetchMovie: FetchMovie, now = new Date()): Promise<void> {
  const { tmdbId, mediaType, rating } = rateInput.parse(raw);
  const where = and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), eq(userTitles.tmdbId, tmdbId));
  if (rating === null) {
    await db.update(userTitles).set({ rating: null, ratedAt: null, updatedAt: now }).where(where);
    return;
  }
  const row = await existing(db, userId, mediaType, tmdbId);
  if (row) {
    await db.update(userTitles).set({ rating, ratedAt: now, updatedAt: now }).where(where);
    return;
  }
  const m = await knownMovie(db, tmdbId, fetchMovie, mediaType);
  await db
    .insert(userTitles)
    .values({ userId, mediaType, tmdbId, status: "watched", addedAt: now, statusChangedAt: now, watchedAt: now, availableAtAdd: m.isAvailable, rating, ratedAt: now })
    .onConflictDoUpdate({ target: [userTitles.userId, userTitles.mediaType, userTitles.tmdbId], set: { rating, ratedAt: now, updatedAt: now } });
}

/** Write, edit or (empty text) delete the review. Reviewing a title that isn't shelved puts it on "watched". */
export async function setReview(db: Db, userId: string, raw: unknown, fetchMovie: FetchMovie, now = new Date(), afterWrite?: (w: ReviewWrite) => void | Promise<void>): Promise<void> {
  const { tmdbId, mediaType, text, visibility } = reviewInput.parse(raw);
  const where = and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), eq(userTitles.tmdbId, tmdbId));
  const row = await existing(db, userId, mediaType, tmdbId);
  const ref = { kind: mediaType, tmdbId } as const;
  const prev = row?.review ? { visibility: row.reviewVisibility, updatedAt: row.reviewUpdatedAt } : null;
  if (text === "") {
    await db.update(userTitles).set({ review: null, reviewCreatedAt: null, reviewUpdatedAt: null, updatedAt: now }).where(where);
    await afterWrite?.({ ref, prev });
    return;
  }
  if (row) {
    await db
      .update(userTitles)
      .set({ review: text, reviewVisibility: visibility, reviewCreatedAt: row.reviewCreatedAt ?? now, reviewUpdatedAt: now, updatedAt: now })
      .where(where);
    await afterWrite?.({ ref, prev });
    return;
  }
  const m = await knownMovie(db, tmdbId, fetchMovie, mediaType);
  await db
    .insert(userTitles)
    .values({ userId, mediaType, tmdbId, status: "watched", addedAt: now, statusChangedAt: now, watchedAt: now, availableAtAdd: m.isAvailable, review: text, reviewVisibility: visibility, reviewCreatedAt: now, reviewUpdatedAt: now })
    .onConflictDoUpdate({
      target: [userTitles.userId, userTitles.mediaType, userTitles.tmdbId],
      set: { review: text, reviewVisibility: visibility, reviewCreatedAt: now, reviewUpdatedAt: now, updatedAt: now },
    });
  await afterWrite?.({ ref, prev });
}

export type TitleState = {
  status: Shelf;
  /** Quarter stars 1..20, or null. */
  rating: number | null;
  review: string | null;
  reviewVisibility: schema.ReviewVisibility;
  reviewCreatedAt: Date | null;
  reviewUpdatedAt: Date | null;
};

/** The user's own entry for one title (null: not on a shelf). */
export async function getTitle(db: Db, userId: string, tmdbId: number, mediaType: MediaType = "movie"): Promise<TitleState | null> {
  const r = await existing(db, userId, mediaType, tmdbId);
  return r
    ? { status: r.status, rating: r.rating, review: r.review, reviewVisibility: r.reviewVisibility, reviewCreatedAt: r.reviewCreatedAt, reviewUpdatedAt: r.reviewUpdatedAt }
    : null;
}

/** Shelf and rating of every title of one media type the user has, or of just `ids` (for the bookmark on every card). */
export async function getTitleStates(db: Db, userId: string, ids?: number[], mediaType: MediaType = "movie"): Promise<Record<number, { status: Shelf; rating: number | null }>> {
  if (ids && ids.length === 0) return {};
  const rows = await db
    .select({ id: userTitles.tmdbId, status: userTitles.status, rating: userTitles.rating })
    .from(userTitles)
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), ids ? inArray(userTitles.tmdbId, ids) : undefined));
  return Object.fromEntries(rows.map((r) => [r.id, { status: r.status, rating: r.rating }]));
}

export type ShelfEntry = {
  movie: MovieItem;
  status: Shelf;
  addedAt: Date;
  statusChangedAt: Date;
  watchedAt: Date | null;
  rating: number | null;
  hasReview: boolean;
  /** On "want to watch", it became available after it was added (the daily sync noticed and notified). */
  nowStreaming: boolean;
  /** When it became (or becomes) available to stream at home: the first home date, else an announced one (YYYY-MM-DD). TV: the latest season's premiere. */
  streamDate: string | null;
};

export async function shelfCounts(db: Db, userId: string, mediaType: MediaType = "movie"): Promise<Record<Shelf, number>> {
  const rows = await db
    .select({ status: userTitles.status, n: sql<number>`count(*)::int` })
    .from(userTitles)
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType)))
    .groupBy(userTitles.status);
  const out: Record<Shelf, number> = { want_to_watch: 0, watching: 0, watched: 0, stopped: 0 };
  for (const r of rows) out[r.status] = r.n;
  return out;
}

/** One shelf, most recently moved first. */
export async function getShelf(db: Db, userId: string, status: Shelf, t: Thresholds): Promise<ShelfEntry[]> {
  const rows = await db
    .select()
    .from(userTitles)
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "movie"), eq(userTitles.status, status)))
    .orderBy(desc(userTitles.statusChangedAt), desc(userTitles.tmdbId));
  const ids = rows.map((r) => r.tmdbId);
  const [found, dates] = await Promise.all([getMoviesByIds(db as never, ids, t, { includeUnlisted: true }), movieStreamDates(db, ids)]);
  const items = new Map(found.map((m) => [m.tmdbId, m]));
  return rows.flatMap((r) => {
    const movie = items.get(r.tmdbId);
    return movie
      ? [
          {
            movie,
            status: r.status,
            addedAt: r.addedAt,
            statusChangedAt: r.statusChangedAt,
            watchedAt: r.watchedAt,
            rating: r.rating,
            hasReview: r.review !== null,
            nowStreaming: r.status === "want_to_watch" && !r.availableAtAdd && r.notifiedAt !== null && movie.where.length > 0,
            streamDate: dates.get(r.tmdbId) ?? null,
          },
        ]
      : [];
  });
}

export type ShowShelfEntry = Omit<ShelfEntry, "movie" | "nowStreaming"> & { show: ShowItem };

/** Movie id → its streaming date (first home date, else an announced home date). */
async function movieStreamDates(db: Db, ids: number[]): Promise<Map<number, string | null>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: schema.movies.tmdbId, home: schema.movies.homeReleaseDate, soon: schema.movies.upcomingHomeDate })
    .from(schema.movies)
    .where(inArray(schema.movies.tmdbId, ids));
  return new Map(rows.map((r) => [r.id, r.home ?? r.soon ?? null]));
}

/** Show id → the latest season's premiere (else the first air date). */
async function showStreamDates(db: Db, ids: number[]): Promise<Map<number, string | null>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: schema.shows.tmdbId, latest: schema.shows.latestSeasonAirDate, first: schema.shows.firstAirDate })
    .from(schema.shows)
    .where(inArray(schema.shows.tmdbId, ids));
  return new Map(rows.map((r) => [r.id, r.latest ?? r.first ?? null]));
}

/** One TV shelf, most recently moved first. (No "now streaming" step for TV: nothing is notified.) */
export async function getShowShelf(db: Db, userId: string, status: Shelf, t: Thresholds): Promise<ShowShelfEntry[]> {
  const rows = await db
    .select()
    .from(userTitles)
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), eq(userTitles.status, status)))
    .orderBy(desc(userTitles.statusChangedAt), desc(userTitles.tmdbId));
  const ids = rows.map((r) => r.tmdbId);
  const [found, dates] = await Promise.all([getShowsByIds(db as never, ids, t, { includeUnlisted: true }), showStreamDates(db, ids)]);
  const items = new Map(found.map((m) => [m.tmdbId, m]));
  return rows.flatMap((r) => {
    const show = items.get(r.tmdbId);
    return show ? [{ show, status: r.status, addedAt: r.addedAt, statusChangedAt: r.statusChangedAt, watchedAt: r.watchedAt, rating: r.rating, hasReview: r.review !== null, streamDate: dates.get(r.tmdbId) ?? null }] : [];
  });
}
