/** Editing the day's `friend_review` bundles (taking entries back out). Split from friend-review-notify.ts so friends.ts can use it without a cycle. */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { notifications } = schema;
const RECIPIENTS_MAX = 500;

export const same = (a: schema.FriendReviewEntry, b: Pick<schema.FriendReviewEntry, "userId" | "kind" | "tmdbId" | "season" | "episode">) =>
  a.userId === b.userId && a.kind === b.kind && a.tmdbId === b.tmdbId && (a.season ?? null) === (b.season ?? null) && (a.episode ?? null) === (b.episode ?? null);

type Bundle = { id: string; payload: schema.FriendReviewPayload };

/** Rewrite (or, when nothing is left, delete) the bundles `rows` after `drop` removed entries. */
async function trim(db: Db, rows: Bundle[], drop: (e: schema.FriendReviewEntry) => boolean) {
  for (const r of rows) {
    const entries = (r.payload.entries ?? []).filter((e) => !drop(e));
    if (entries.length === (r.payload.entries ?? []).length) continue;
    if (entries.length === 0) await db.delete(notifications).where(eq(notifications.id, r.id));
    else await db.update(notifications).set({ payload: { entries } }).where(eq(notifications.id, r.id));
  }
}

/** A review was deleted or made private: take it out of the recent bundles of everyone (a bell must not outlive the review's visibility). */
export async function retractFriendReview(db: Db, authorId: string, ref: Pick<schema.FriendReviewEntry, "kind" | "tmdbId"> & { season?: number | null; episode?: number | null }, now = new Date()) {
  const probe = JSON.stringify({ entries: [{ userId: authorId, kind: ref.kind, tmdbId: ref.tmdbId, season: ref.season ?? null, episode: ref.episode ?? null }] });
  const rows = (await db
    .select({ id: notifications.id, payload: notifications.payload })
    .from(notifications)
    .where(and(eq(notifications.type, "friend_review"), gte(notifications.createdAt, new Date(now.getTime() - 3 * 86_400_000)), sql`${notifications.payload} @> ${probe}::jsonb`))
    .orderBy(desc(notifications.createdAt))
    .limit(RECIPIENTS_MAX)) as Bundle[];
  await trim(db, rows, (e) => same(e, { userId: authorId, kind: ref.kind, tmdbId: ref.tmdbId, season: ref.season ?? null, episode: ref.episode ?? null }));
}

/** Take every entry by `authorId` out of `recipientId`'s bundles (the recipient muted, blocked or unfriended them). */
export async function dropAuthorFromBundles(db: Db, recipientId: string, authorId: string) {
  const probe = JSON.stringify({ entries: [{ userId: authorId }] });
  const rows = (await db
    .select({ id: notifications.id, payload: notifications.payload })
    .from(notifications)
    .where(and(eq(notifications.userId, recipientId), eq(notifications.type, "friend_review"), sql`${notifications.payload} @> ${probe}::jsonb`))
    .limit(1000)) as Bundle[];
  await trim(db, rows, (e) => e.userId === authorId);
}

