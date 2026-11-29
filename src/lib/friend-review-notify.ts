/**
 * Friends' review notifications (`friend_review`), the database side. Written when a friend saves a review (the actions call this after the
 * response, so the save stays fast): ONE row per recipient per day (`dedupe_key` = the US date), updated as more reviews come in that day
 * ("Sarah and 2 others posted reviews: …") and marked unread again. Recipients are the author's accepted friends who may read the review (a
 * public or friends-only review; never a private one), who haven't muted the author, haven't blocked / been blocked by them and have the
 * "Friends' reviews" toggle on. No review text and no TMDB data (title, episode name, poster) is stored in the payload: the bell looks the current title up by id. Pure copy: friend-review.ts. No `server-only`: tests and jobs use it.
 */
import { and, eq, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { todayUS } from "./format";
import { isNewsWorthy, type ReviewWrite } from "./friend-review";
import { retractFriendReview, same } from "./friend-review-bundles";
import { pushConfigured } from "./push-config";
import { deliverPendingPush } from "./push-delivery";
import { getReviewItem } from "./tv-reviews";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { notifications, friendships: fs, userSettings, userBlocks, userMutes, notificationPrefs } = schema;

export const BUNDLE_MAX_ENTRIES = 30;
const RECIPIENTS_MAX = 500;

/** The author's friends who should hear about a review: accepted, not blocked either way, haven't muted the author, toggle on. */
export async function reviewRecipients(db: Db, authorId: string): Promise<string[]> {
  const rows = await db
    .select({ id: sql<string>`case when ${fs.requesterId} = ${authorId} then ${fs.addresseeId} else ${fs.requesterId} end` })
    .from(fs)
    .where(
      and(
        eq(fs.status, "accepted"),
        sql`(${fs.requesterId} = ${authorId} or ${fs.addresseeId} = ${authorId})`,
        sql`not exists (select 1 from ${userBlocks} b where (b.blocker_id = ${authorId} and b.blocked_id = (case when ${fs.requesterId} = ${authorId} then ${fs.addresseeId} else ${fs.requesterId} end)) or (b.blocked_id = ${authorId} and b.blocker_id = (case when ${fs.requesterId} = ${authorId} then ${fs.addresseeId} else ${fs.requesterId} end)))`,
        sql`not exists (select 1 from ${userMutes} m where m.muted_user_id = ${authorId} and m.user_id = (case when ${fs.requesterId} = ${authorId} then ${fs.addresseeId} else ${fs.requesterId} end))`,
        sql`not exists (select 1 from ${notificationPrefs} p where p.type = 'friend_review' and p.enabled = false and p.user_id = (case when ${fs.requesterId} = ${authorId} then ${fs.addresseeId} else ${fs.requesterId} end))`,
      ),
    )
    .limit(RECIPIENTS_MAX);
  return rows.map((r) => r.id);
}

/** Add (or replace) one entry in the recipient's bundle of the day, creating the bundle when it is the first. One transaction per recipient. */
async function addToBundle(db: Db, userId: string, entry: schema.FriendReviewEntry, day: string, now: Date) {
  await db.transaction(async (tx) => {
    const key = { userId, type: "friend_review" as const, mediaType: "movie" as const, tmdbId: 0, dedupeKey: day };
    const [made] = await tx.insert(notifications).values({ ...key, payload: { entries: [entry] }, createdAt: now }).onConflictDoNothing().returning({ id: notifications.id });
    if (made) return;
    const [row] = await tx
      .select({ id: notifications.id, payload: notifications.payload })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.type, "friend_review"), eq(notifications.mediaType, "movie"), eq(notifications.tmdbId, 0), eq(notifications.dedupeKey, day)))
      .for("update");
    if (!row) return;
    const entries = [...((row.payload as schema.FriendReviewPayload).entries ?? []).filter((e) => !same(e, entry)), entry].slice(-BUNDLE_MAX_ENTRIES);
    await tx.update(notifications).set({ payload: { entries }, readAt: null, createdAt: now, pushPendingAt: now }).where(eq(notifications.id, row.id));
  });
}

/**
 * A review was just saved or deleted: tell the author's friends (bundled), or take it back out of today's unread bundles when it is gone or
 * now private. Never throws (a notification must not fail a save): returns how many recipients were told.
 */
export async function notifyFriendsOfReview(db: Db, authorId: string, w: ReviewWrite, now = new Date()): Promise<number> {
  try {
    const item = await getReviewItem(db, authorId, w.ref);
    if (!item || item.visibility === "private") {
      // Only a review that was shared before can be in somebody's bundle.
      if (w.prev && w.prev.visibility !== "private") await retractFriendReview(db, authorId, w.ref, now);
      return 0;
    }
    if (!isNewsWorthy(w.prev, item.visibility, now)) return 0;
    const [me] = await db.select({ handle: userSettings.handle }).from(userSettings).where(eq(userSettings.userId, authorId));
    if (!me?.handle) return 0; // no handle: nobody could open them
    const recipients = await reviewRecipients(db, authorId);
    const entry: schema.FriendReviewEntry = { userId: authorId, kind: item.kind, tmdbId: item.tmdbId, season: item.season, episode: item.episode, rating: item.rating, at: now.toISOString() };
    const day = todayUS(now);
    for (const r of recipients) await addToBundle(db, r, entry, day, now);
    // Runs in `after()` already: push the (throttled) bundles right here. Never throws; does nothing without VAPID keys.
    if (pushConfigured()) await deliverPendingPush(db, { userIds: recipients, now });
    return recipients.length;
  } catch (e) {
    console.error("friend review notification failed:", e instanceof Error ? e.message : e);
    return 0;
  }
}
