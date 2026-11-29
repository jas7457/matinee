import { and, desc, eq, inArray, isNull, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { NOT_INTERESTED_PAGE } from "./not-interested-page";
import { notInterestedInput, type MediaType } from "./validation";

const { movies, shows, userNotInterested, userTitles } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** At most this many titles per user (keeps the table and the Library list bounded). */
export const NOT_INTERESTED_MAX = 5000;
export { NOT_INTERESTED_PAGE };

/**
 * "Not interested": a title the user doesn't want in discovery. Everything here acts on `userId` ONLY (from the session, never the request).
 * Not a shelf: no rating or review, never counts as Watched / Want to watch. See `userNotInterested` in the schema.
 */

/**
 * The single anti-join the browse queries add when someone is signed in: `not exists (… this user's Not interested row for this title)`.
 * `idColumn` is the query's own id column (`movies.tmdbId` / `shows.tmdbId`); the primary key (user, media, id) makes it one index probe per row.
 */
export function notInterestedCond(userId: string, media: MediaType, idColumn: AnyColumn): SQL {
  return sql`not exists (select 1 from ${userNotInterested} where ${userNotInterested.userId} = ${userId} and ${userNotInterested.mediaType} = ${media} and ${userNotInterested.tmdbId} = ${idColumn})`;
}

/** The user's Not interested ids of one media type (small: capped at NOT_INTERESTED_MAX). Used to post-filter lists that don't come from our queries. */
export async function getNotInterestedIds(db: Db, userId: string, media: MediaType): Promise<Set<number>> {
  const rows = await db
    .select({ id: userNotInterested.tmdbId })
    .from(userNotInterested)
    .where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, media)));
  return new Set(rows.map((r) => r.id));
}

/** Which of these ids (one media type) are Not interested: for the marker on search results, lists and the Library (any number of ids, looked up 200 at a time). */
export async function notInterestedAmong(db: Db, userId: string, media: MediaType, ids: number[]): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const rows = await db
      .select({ id: userNotInterested.tmdbId })
      .from(userNotInterested)
      .where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, media), inArray(userNotInterested.tmdbId, ids.slice(i, i + 200))));
    out.push(...rows.map((r) => r.id));
  }
  return out;
}

export type MarkResult = {
  /** It was on "Want to watch" and has been taken off (the only shelf it leaves; see `setNotInterested`). `undoNotInterested` puts it back exactly. */
  removedFromWant: boolean;
};

/**
 * Mark a movie or show "Not interested". Idempotent. The title must be one we hold (its page opens it first), adult titles don't exist for us.
 *
 * Shelf interaction (decided, documented in PLAN.md): "Want to watch" and "Not interested" contradict each other, so a title on **Want to watch**
 * is taken off it (the row goes; the caller's Undo puts it back). A title on **Watching / Watched / Stopped** (you have engaged with it) or one
 * with a rating or review stays where it is: Not interested only keeps it out of discovery.
 *
 * The removed row's own values (added, status changed, available-at-add, notified) are kept on the Not interested row (`prev_*`) so
 * `undoNotInterested` can re-insert it exactly. The insert and the delete are one transaction: both happen or neither.
 */
export async function setNotInterested(db: Db, userId: string, raw: unknown, now = new Date()): Promise<MarkResult> {
  const { tmdbId, mediaType } = notInterestedInput.parse(raw);
  const [known] =
    mediaType === "tv"
      ? await db.select({ adult: shows.adult }).from(shows).where(eq(shows.tmdbId, tmdbId))
      : await db.select({ adult: movies.adult }).from(movies).where(eq(movies.tmdbId, tmdbId));
  if (!known || known.adult) throw new Error(mediaType === "tv" ? "Show not found" : "Movie not found");

  return db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(userNotInterested).where(eq(userNotInterested.userId, userId));
    if (n >= NOT_INTERESTED_MAX) {
      const already = await tx
        .select({ id: userNotInterested.tmdbId })
        .from(userNotInterested)
        .where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, mediaType), eq(userNotInterested.tmdbId, tmdbId)));
      if (!already.length) throw new Error("You have marked too many titles. Bring some back first.");
    }

    const [gone] = await tx
      .delete(userTitles)
      .where(
        and(
          eq(userTitles.userId, userId),
          eq(userTitles.mediaType, mediaType),
          eq(userTitles.tmdbId, tmdbId),
          eq(userTitles.status, "want_to_watch"),
          isNull(userTitles.rating),
          isNull(userTitles.review),
        ),
      )
      .returning({ addedAt: userTitles.addedAt, statusChangedAt: userTitles.statusChangedAt, availableAtAdd: userTitles.availableAtAdd, notifiedAt: userTitles.notifiedAt });
    const prev = gone ? { hadShelf: true, prevAddedAt: gone.addedAt, prevStatusChangedAt: gone.statusChangedAt, prevAvailableAtAdd: gone.availableAtAdd, prevNotifiedAt: gone.notifiedAt } : null;
    const insert = tx.insert(userNotInterested).values({ userId, mediaType, tmdbId, createdAt: now, ...prev });
    // Already marked: keep the first mark (and its saved shelf values) unless a Want to watch row has turned up since: then it is the one to restore.
    await (prev ? insert.onConflictDoUpdate({ target: [userNotInterested.userId, userNotInterested.mediaType, userNotInterested.tmdbId], set: prev }) : insert.onConflictDoNothing());
    return { removedFromWant: !!gone };
  });
}

/** Bring a title back into discovery. Idempotent. (Doesn't touch shelves: the Library's Undo; the page's Undo is `undoNotInterested`.) */
export async function clearNotInterested(db: Db, userId: string, raw: unknown): Promise<void> {
  const { tmdbId, mediaType } = notInterestedInput.parse(raw);
  await db.delete(userNotInterested).where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, mediaType), eq(userNotInterested.tmdbId, tmdbId)));
}

/**
 * Undo of "Not interested" right after marking it: deletes the Not interested row and, when marking took the title off Want to watch, puts the
 * shelf row back EXACTLY as it was (`added_at`, `status_changed_at`, `available_at_add`, `notified_at`: so it keeps its place, friends are not told
 * again that you want to watch it, and arrival alerts behave as before). If the title has a shelf row again meanwhile (another tab), that one is kept.
 * Idempotent: nothing to undo (already unmarked) changes nothing. One transaction.
 */
export async function undoNotInterested(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ restored: boolean }> {
  const { tmdbId, mediaType } = notInterestedInput.parse(raw);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(userNotInterested)
      .where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, mediaType), eq(userNotInterested.tmdbId, tmdbId)))
      .returning();
    if (!row?.hadShelf || !row.prevAddedAt || !row.prevStatusChangedAt) return { restored: false };
    const back = await tx
      .insert(userTitles)
      .values({
        userId,
        mediaType,
        tmdbId,
        status: "want_to_watch",
        addedAt: row.prevAddedAt,
        statusChangedAt: row.prevStatusChangedAt,
        availableAtAdd: row.prevAvailableAtAdd ?? false,
        notifiedAt: row.prevNotifiedAt,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: userTitles.tmdbId });
    return { restored: back.length > 0 };
  });
}

/** Is this one title Not interested for the user? (the detail pages) */
export async function isNotInterested(db: Db, userId: string, media: MediaType, tmdbId: number): Promise<boolean> {
  const rows = await db
    .select({ id: userNotInterested.tmdbId })
    .from(userNotInterested)
    .where(and(eq(userNotInterested.userId, userId), eq(userNotInterested.mediaType, media), eq(userNotInterested.tmdbId, tmdbId)));
  return rows.length > 0;
}

export async function countNotInterested(db: Db, userId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(userNotInterested).where(eq(userNotInterested.userId, userId));
  return r?.n ?? 0;
}

export type NotInterestedItem = {
  mediaType: MediaType;
  tmdbId: number;
  title: string;
  /** Release (movie) or first-air (show) year. */
  year: number | null;
  posterPath: string | null;
  at: Date;
  href: string;
};

/** The user's Not interested titles, newest first. `page` starts at 1. */
export async function listNotInterested(db: Db, userId: string, page = 1): Promise<{ items: NotInterestedItem[]; hasMore: boolean; total: number }> {
  const p = Math.min(Math.max(Math.floor(page) || 1, 1), Math.ceil(NOT_INTERESTED_MAX / NOT_INTERESTED_PAGE));
  const rows = await db
    .select({ mediaType: userNotInterested.mediaType, tmdbId: userNotInterested.tmdbId, at: userNotInterested.createdAt })
    .from(userNotInterested)
    .where(eq(userNotInterested.userId, userId))
    .orderBy(desc(userNotInterested.createdAt), desc(userNotInterested.tmdbId))
    .limit(NOT_INTERESTED_PAGE + 1)
    .offset((p - 1) * NOT_INTERESTED_PAGE);
  const hasMore = rows.length > NOT_INTERESTED_PAGE;
  const page_ = rows.slice(0, NOT_INTERESTED_PAGE);
  const movieIds = page_.filter((r) => r.mediaType === "movie").map((r) => r.tmdbId);
  const showIds = page_.filter((r) => r.mediaType === "tv").map((r) => r.tmdbId);
  const [ms, ss, total] = await Promise.all([
    movieIds.length ? db.select({ id: movies.tmdbId, title: movies.title, date: movies.firstUsReleaseDate, theatrical: movies.usTheatricalDate, posterPath: movies.posterPath }).from(movies).where(inArray(movies.tmdbId, movieIds)) : [],
    showIds.length ? db.select({ id: shows.tmdbId, title: shows.name, date: shows.firstAirDate, posterPath: shows.posterPath }).from(shows).where(inArray(shows.tmdbId, showIds)) : [],
    countNotInterested(db, userId),
  ]);
  const year = (d: string | Date | null | undefined) => {
    const y = d ? Number(String(d).slice(0, 4)) : NaN;
    return Number.isFinite(y) && y > 0 ? y : null;
  };
  const movieBy = new Map(ms.map((m) => [m.id, m]));
  const showBy = new Map(ss.map((s) => [s.id, s]));
  const items = page_.flatMap((r): NotInterestedItem[] => {
    if (r.mediaType === "tv") {
      const s = showBy.get(r.tmdbId);
      return s ? [{ mediaType: "tv", tmdbId: r.tmdbId, title: s.title, year: year(s.date), posterPath: s.posterPath, at: r.at, href: `/tv/${r.tmdbId}` }] : [];
    }
    const m = movieBy.get(r.tmdbId);
    return m ? [{ mediaType: "movie", tmdbId: r.tmdbId, title: m.title, year: year(m.date ?? m.theatrical), posterPath: m.posterPath, at: r.at, href: `/movie/${r.tmdbId}` }] : [];
  });
  return { items, hasMore, total };
}
