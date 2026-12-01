import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PgColumn, PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { loadCountry } from "./country-load";
import { tcOn } from "./title-country-sql";
import type { Shelf } from "./shelves";
import type { ReviewWrite } from "./friend-review";
import { rateInput, removeInput, reviewInput, setStatusInput, type MediaType } from "./validation";

const { movies, shows, userTitles, userNotInterested, titleCountry } = schema;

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
async function knownMovie(db: Db, userId: string, tmdbId: number, fetchMovie: FetchMovie, mediaType: MediaType = "movie"): Promise<{ isAvailable: boolean }> {
  // "Streamable right now" is about the user's own country.
  const country = await loadCountry(db, userId);
  const find = async () => {
    const row =
      mediaType === "tv"
        ? (await db.select({ isAvailable: titleCountry.isAvailable, adult: shows.adult }).from(shows).leftJoin(titleCountry, tcOn("tv", shows.tmdbId, country)).where(eq(shows.tmdbId, tmdbId)))[0]
        : (await db.select({ isAvailable: titleCountry.isAvailable, adult: movies.adult }).from(movies).leftJoin(titleCountry, tcOn("movie", movies.tmdbId, country)).where(eq(movies.tmdbId, tmdbId)))[0];
    return row && { isAvailable: !!row.isAvailable, adult: row.adult };
  };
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
  const m = row && status !== "want_to_watch" ? { isAvailable: row.availableAtAdd } : await knownMovie(db, userId, tmdbId, fetchMovie, mediaType);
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

export type RemoveResult = {
  /** The deleted row, so an Undo can put it back (undefined: there was nothing to delete). */
  gone?: typeof userTitles.$inferSelect;
  /** `onlyIfBare` refused: the title has a rating and / or a review (what the confirm has to warn about). Nothing was changed. */
  hasExtras?: { rating: number | null; review: boolean };
};

/**
 * Take a title off every shelf. Also deletes its rating and review, so the one-tap toggle sends `onlyIfBare`: then only a row with neither goes
 * (`where rating is null and review is null`), and a row that has one is left alone and answered as `hasExtras` (the client asks first). Idempotent.
 */
export async function removeTitle(db: Db, userId: string, raw: unknown): Promise<RemoveResult> {
  const { tmdbId, mediaType, onlyIfBare } = removeInput.parse(raw);
  const mine = and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), eq(userTitles.tmdbId, tmdbId));
  const [gone] = await db
    .delete(userTitles)
    .where(onlyIfBare ? and(mine, isNull(userTitles.rating), isNull(userTitles.review)) : mine)
    .returning();
  if (gone || !onlyIfBare) return { gone };
  const kept = await existing(db, userId, mediaType, tmdbId);
  return kept ? { hasExtras: { rating: kept.rating, review: kept.review !== null } } : {};
}

export type RestoreResult = {
  /** restored: the removed row is back; merged: the title was back on a shelf meanwhile, it keeps that shelf and got the rating / review back; kept: back already, nothing to add. */
  outcome: "restored" | "merged" | "kept";
  /** The shelf the title is on now. */
  shelf: Shelf;
  /** What a merge brought back. */
  gained: ("rating" | "review")[];
};

/**
 * Undo of a removal: put the deleted row back EXACTLY (shelf, added / changed / watched dates, availability, notified, rating, review and its dates), so the
 * title keeps its place, friends' feeds aren't told again and arrival alerts behave as before. If a row exists meanwhile (re-added from the one-tap button or
 * another tab), Undo still counts: a current row with no rating and no review is replaced by the removed one (it has nothing to lose); one that already has
 * a rating / review keeps its shelf and rating / review, and only the missing ones come back from the removed row (`coalesce`, never an overwrite).
 * A title back on Want to watch ends "Not interested", like `setStatus`. One transaction.
 */
export async function restoreTitle(db: Db, userId: string, row: typeof userTitles.$inferInsert, now = new Date()): Promise<RestoreResult> {
  const mediaType = row.mediaType ?? "movie";
  const t = userTitles;
  return db.transaction(async (tx) => {
    const [cur] = await tx
      .select()
      .from(t)
      .where(and(eq(t.userId, userId), eq(t.mediaType, mediaType), eq(t.tmdbId, row.tmdbId)))
      .for("update");
    const bare = !cur || (cur.rating === null && cur.review === null);
    // The row is "bare" (nothing to lose) when no rating and no review: then every column comes from the removed row.
    const isBare = sql`(${t.rating} is null and ${t.review} is null)`;
    const pick = (col: PgColumn, name: string) => sql`case when ${isBare} then excluded.${sql.raw(`"${name}"`)} else ${col} end`;
    const group = (lead: PgColumn, col: PgColumn, name: string) => sql`case when ${isBare} or ${lead} is null then excluded.${sql.raw(`"${name}"`)} else ${col} end`;
    await tx
      .insert(t)
      .values({ ...row, userId, updatedAt: now })
      .onConflictDoUpdate({
        target: [t.userId, t.mediaType, t.tmdbId],
        set: {
          status: pick(t.status, "status"),
          addedAt: pick(t.addedAt, "added_at"),
          statusChangedAt: pick(t.statusChangedAt, "status_changed_at"),
          watchedAt: pick(t.watchedAt, "watched_at"),
          availableAtAdd: pick(t.availableAtAdd, "available_at_add"),
          notifiedAt: pick(t.notifiedAt, "notified_at"),
          createdAt: pick(t.createdAt, "created_at"),
          rating: group(t.rating, t.rating, "rating"),
          ratedAt: group(t.rating, t.ratedAt, "rated_at"),
          review: group(t.review, t.review, "review"),
          reviewVisibility: group(t.review, t.reviewVisibility, "review_visibility"),
          reviewCreatedAt: group(t.review, t.reviewCreatedAt, "review_created_at"),
          reviewUpdatedAt: group(t.review, t.reviewUpdatedAt, "review_updated_at"),
          updatedAt: now,
        },
      });
    const shelf = bare ? row.status : cur.status;
    if (shelf === "want_to_watch" && bare) {
      await tx.delete(userNotInterested).where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, mediaType), eq(userNotInterested.tmdbId, row.tmdbId)));
    }
    if (bare) return { outcome: "restored", shelf, gained: [] };
    const gained: ("rating" | "review")[] = [];
    if (cur.rating === null && row.rating != null) gained.push("rating");
    if (cur.review === null && row.review != null) gained.push("review");
    return { outcome: gained.length ? "merged" : "kept", shelf, gained };
  });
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
  const m = await knownMovie(db, userId, tmdbId, fetchMovie, mediaType);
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
  const m = await knownMovie(db, userId, tmdbId, fetchMovie, mediaType);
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
export async function getTitleStates(db: Db, userId: string, ids?: number[], mediaType: MediaType = "movie"): Promise<Record<number, { status: Shelf; rating: number | null; /** There is a review (its text isn't loaded). */ hasReview: boolean }>> {
  if (ids && ids.length === 0) return {};
  const rows = await db
    .select({ id: userTitles.tmdbId, status: userTitles.status, rating: userTitles.rating, hasReview: sql<boolean>`${userTitles.review} is not null` })
    .from(userTitles)
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mediaType), ids ? inArray(userTitles.tmdbId, ids) : undefined));
  return Object.fromEntries(rows.map((r) => [r.id, { status: r.status, rating: r.rating, hasReview: r.hasReview }]));
}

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
