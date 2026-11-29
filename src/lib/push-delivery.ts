/**
 * Web push delivery: ONE central place that turns notification rows into pushes. `notifications` is the outbox:
 *   - a row is "pending" (`push_pending_at` set) from the moment it is created (column default) or, for a bundle (friend reviews, "added movies"),
 *     whenever it gets new content; nothing else has to know about push;
 *   - `deliverPendingPush` (called after request-time inserts, and at the end of every sync job) looks at the pending rows, decides per row,
 *     claims them atomically (so two runners never push the same row twice) and sends to the user's devices.
 * Decisions per row: the user has no device / push is off for them (global switch, or the type's In-app or Push switch in Settings) / the row is already read / it is stale (> 2 days) / it was filtered out
 * by the bell's privacy rules → no push (it just stops being pending); a BUNDLE pushed within the last 3 hours waits (stays pending, the next run
 * sends one push with the latest content); more than 3 pending at once for one user → one summary push instead of a burst. Sends never throw:
 * 404 / 410 delete the device, other failures count up (a device that keeps failing is skipped for longer, then dropped).
 * No `server-only`: the sync jobs run this in plain Node. Without VAPID keys nothing is sent (logged once) and the rows stay pending (bounded by their age).
 */
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { disabledTypes, pushAllowed, pushOffTypes, pushOffUsers } from "./notification-prefs";
import { listNotifications, unreadCount } from "./notifications";
import { BUNDLE_PUSH_THROTTLE_MS, BUNDLE_TYPES, PUSH_BACKOFF_BASE_MS, PUSH_MAX_AGE_MS, PUSH_MAX_FAILURES, pushConfigured, VAPID_PUBLIC_KEY } from "./push-config";
import { PUSH_BADGE, PUSH_ICON, pushPayload, testPayload, type PushPayload } from "./push-payload";

const { notifications, pushSubscriptions } = schema;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
/** Sends one push; resolves with the push service's HTTP status (0 = network failure / timeout). Never throws. */
export type PushSender = (target: PushTarget, body: string) => Promise<{ status: number }>;

/** More than this many pending for one user in one run → a single summary push. */
export const BURST_LIMIT = 3;

let warned = false;
/** The real sender (the `web-push` package, VAPID from the environment). Loaded lazily so tests and pages that never push don't pay for it. */
export const webPushSender: PushSender = async (target, body) => {
  try {
    // web-push 4 is ESM with named exports only (no default); VAPID goes with each call (no module-level state).
    const webpush = await import("web-push");
    const r = await webpush.sendNotification(target, body, { vapidDetails: { subject: process.env.VAPID_SUBJECT!, publicKey: VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY! }, TTL: 86_400, timeout: 10_000, urgency: "normal" });
    return { status: r.statusCode };
  } catch (e) {
    const status = typeof (e as { statusCode?: unknown })?.statusCode === "number" ? (e as { statusCode: number }).statusCode : 0;
    return { status };
  }
};

/** Skip a device that failed recently: 10 min after the first failure, doubling, at most a day. */
export function inBackoff(failureCount: number, lastFailureAt: Date | null, now: Date): boolean {
  if (failureCount <= 0 || !lastFailureAt) return false;
  const wait = Math.min(PUSH_BACKOFF_BASE_MS * 2 ** (failureCount - 1), 86_400_000);
  return now.getTime() - lastFailureAt.getTime() < wait;
}

export type SendSummary = { sent: number; removed: number; failed: number; skipped: number };

/** Send one payload to every eligible device of a user and record what happened (success, gone, failed). Never throws. */
export async function sendToUser(db: Db, userId: string, payload: PushPayload, opts: { send?: PushSender; now?: Date } = {}): Promise<SendSummary> {
  const send = opts.send ?? webPushSender;
  const now = opts.now ?? new Date();
  const out: SendSummary = { sent: 0, removed: 0, failed: 0, skipped: 0 };
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  const body = JSON.stringify(payload);
  for (const s of subs) {
    if (inBackoff(s.failureCount, s.lastFailureAt, now)) {
      out.skipped++;
      continue;
    }
    const { status } = await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
    if (status >= 200 && status < 300) {
      out.sent++;
      await db.update(pushSubscriptions).set({ lastSuccessAt: now, failureCount: 0, lastFailureAt: null }).where(eq(pushSubscriptions.id, s.id));
    } else if (status === 404 || status === 410) {
      out.removed++;
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
    } else if (s.failureCount + 1 >= PUSH_MAX_FAILURES) {
      out.removed++;
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
    } else {
      out.failed++;
      await db.update(pushSubscriptions).set({ failureCount: s.failureCount + 1, lastFailureAt: now }).where(eq(pushSubscriptions.id, s.id));
    }
  }
  return out;
}

/** "Send test notification": to every device of the user. Returns how many devices accepted it. */
export async function sendTestPush(db: Db, userId: string, opts: { send?: PushSender; now?: Date } = {}): Promise<SendSummary & { configured: boolean }> {
  if (!opts.send && !pushConfigured()) return { sent: 0, removed: 0, failed: 0, skipped: 0, configured: false };
  return { ...(await sendToUser(db, userId, { ...testPayload(), unread: await unreadCount(db, userId) }, opts)), configured: true };
}

export type DeliverSummary = { considered: number; pushed: number; summaries: number; dropped: number; waiting: number; devices: number; removed: number; configured: boolean };

/**
 * Push whatever is pending (all users, or `userIds`). Safe to call any time, any number of times, from any process; never throws
 * (a failure is logged and the rows stay pending for the next run).
 */
export async function deliverPendingPush(db: Db, opts: { userIds?: string[]; send?: PushSender; now?: Date } = {}): Promise<DeliverSummary> {
  const sum: DeliverSummary = { considered: 0, pushed: 0, summaries: 0, dropped: 0, waiting: 0, devices: 0, removed: 0, configured: true };
  if (!opts.send && !pushConfigured()) {
    if (!warned) console.warn("web push: VAPID_PRIVATE_KEY / VAPID_SUBJECT are not set; push notifications are not sent.");
    warned = true;
    return { ...sum, configured: false };
  }
  try {
    await deliver(db, opts, sum);
  } catch (e) {
    console.error("web push delivery failed:", e instanceof Error ? e.message : e);
  }
  return sum;
}

async function deliver(db: Db, opts: { userIds?: string[]; send?: PushSender; now?: Date }, sum: DeliverSummary) {
  const now = opts.now ?? new Date();
  if (opts.userIds && opts.userIds.length === 0) return;
  const stale = new Date(now.getTime() - PUSH_MAX_AGE_MS);
  const scope = opts.userIds ? inArray(notifications.userId, [...new Set(opts.userIds)]) : undefined;
  // Too old to be news any more: stop being pending without a push.
  const cleared = await db.update(notifications).set({ pushPendingAt: null }).where(and(isNotNull(notifications.pushPendingAt), lt(notifications.pushPendingAt, stale), scope)).returning({ id: notifications.id });
  sum.dropped += cleared.length;

  const pending = await db
    .select({ id: notifications.id, userId: notifications.userId, type: notifications.type, readAt: notifications.readAt, pushedAt: notifications.pushedAt, pendingAt: notifications.pushPendingAt })
    .from(notifications)
    .where(and(isNotNull(notifications.pushPendingAt), scope))
    .orderBy(notifications.createdAt)
    .limit(2000);
  sum.considered = pending.length;
  if (!pending.length) return;
  const byUser = new Map<string, typeof pending>();
  for (const r of pending) (byUser.get(r.userId) ?? byUser.set(r.userId, []).get(r.userId)!).push(r);
  const users = [...byUser.keys()];

  // Who has a device, and who switched what off (global push, per type In-app / Push: a push needs all three on).
  const withDevice = new Set<string>();
  for (let i = 0; i < users.length; i += 1000) for (const r of await db.selectDistinct({ u: pushSubscriptions.userId }).from(pushSubscriptions).where(inArray(pushSubscriptions.userId, users.slice(i, i + 1000)))) withDevice.add(r.u);
  const switchedOff = await disabledTypes(db, users);
  const pushOff = await pushOffTypes(db, users);
  const globalOff = await pushOffUsers(db, users);

  const stop = async (ids: string[]) => {
    if (!ids.length) return;
    await db.update(notifications).set({ pushPendingAt: null }).where(and(inArray(notifications.id, ids), isNotNull(notifications.pushPendingAt)));
  };

  for (const [userId, rows] of byUser) {
    // No push for: no device, the global push switch off, the type's In-app or Push off, already read.
    const allowed = (type: string) => pushAllowed({ global: !globalOff.has(userId), inApp: !switchedOff.get(userId)?.has(type), push: !pushOff.get(userId)?.has(type) });
    const noPush = rows.filter((r) => !withDevice.has(userId) || !allowed(r.type) || r.readAt !== null);
    await stop(noPush.map((r) => r.id));
    sum.dropped += noPush.length;
    let todo = rows.filter((r) => !noPush.includes(r));
    // A bundle pushed within the last few hours waits (stays pending).
    const waiting = todo.filter((r) => BUNDLE_TYPES.includes(r.type) && r.pushedAt && now.getTime() - r.pushedAt.getTime() < BUNDLE_PUSH_THROTTLE_MS);
    sum.waiting += waiting.length;
    todo = todo.filter((r) => !waiting.includes(r));
    if (!todo.length) continue;

    // Render with the bell's own privacy filters; rows that don't render (deleted friend, blocked, muted…) are dropped.
    const items = await listNotifications(db, userId, 200, todo.map((r) => r.id));
    const itemById = new Map(items.map((i) => [i.id, i]));
    const missing = todo.filter((r) => !itemById.has(r.id));
    await stop(missing.map((r) => r.id));
    sum.dropped += missing.length;
    todo = todo.filter((r) => itemById.has(r.id));
    if (!todo.length) continue;

    // Claim atomically: only the runner that clears the flag sends (a bundle updated meanwhile has a newer value and stays pending).
    // Postgres keeps microseconds, a JS Date only milliseconds: compare at millisecond precision.
    const claimed = new Set<string>();
    for (const r of todo) {
      const got = await db
        .update(notifications)
        .set({ pushPendingAt: null })
        .where(and(eq(notifications.id, r.id), sql`date_trunc('milliseconds', ${notifications.pushPendingAt}) = ${r.pendingAt!.toISOString()}::timestamptz`))
        .returning({ id: notifications.id });
      if (got.length) claimed.add(r.id);
    }
    todo = todo.filter((r) => claimed.has(r.id));
    if (!todo.length) continue;

    const unread = await unreadCount(db, userId);
    const payloads: PushPayload[] = todo.length > BURST_LIMIT ? [{ title: "Matinee", body: `You have ${todo.length} new notifications.`, url: "/notifications", tag: "matinee-summary", icon: PUSH_ICON, badge: PUSH_BADGE, unread }] : todo.map((r) => ({ ...pushPayload(itemById.get(r.id)!), unread }));
    let accepted = 0;
    for (const p of payloads) {
      const s = await sendToUser(db, userId, p, opts);
      accepted += s.sent;
      sum.devices += s.sent;
      sum.removed += s.removed;
    }
    if (accepted > 0) {
      await db.update(notifications).set({ pushedAt: now }).where(inArray(notifications.id, todo.map((r) => r.id)));
      if (payloads.length === 1 && todo.length > 1) sum.summaries++;
      else sum.pushed += todo.length;
    } else {
      // Nobody accepted it (every device failed, was in back-off or was removed): put the rows back so a later run retries (bounded by their age).
      // Only while the user still has a device (a removed one leaves nothing to retry on).
      const still = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).limit(1);
      if (still.length) await db.update(notifications).set({ pushPendingAt: now }).where(and(inArray(notifications.id, todo.map((r) => r.id)), sql`${notifications.pushPendingAt} is null`));
    }
  }
}
