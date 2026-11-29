import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import type { SyncDb } from "../sync/run";
import { makeDb, mkUser } from "../test/tv-helpers";
import { BUNDLE_PUSH_THROTTLE_MS, PUSH_BACKOFF_BASE_MS, PUSH_MAX_AGE_MS, PUSH_MAX_FAILURES } from "./push-config";
import { BURST_LIMIT, deliverPendingPush, inBackoff, sendTestPush, type PushSender, type PushTarget } from "./push-delivery";
import type { PushPayload } from "./push-payload";
import { setGlobalPush, setNotificationPref, setPushPref } from "./notification-prefs";

const { notifications, pushSubscriptions, notificationPrefs, userSettings, friendships, userMutes } = schema;

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("push-delivery");
});

const EP = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;
const T0 = new Date();
const later = (ms: number, from = T0) => new Date(from.getTime() + ms);

/** A fake push service: records every send; the status per endpoint comes from `statuses` (default 201). */
function fakeSender(statuses: Record<string, number> = {}) {
  const sent: { endpoint: string; payload: PushPayload }[] = [];
  const send: PushSender = async (t: PushTarget, body: string) => {
    sent.push({ endpoint: t.endpoint, payload: JSON.parse(body) });
    return { status: statuses[t.endpoint] ?? 201 };
  };
  return { send, sent, statuses };
}

const device = (userId: string, n: string, over: Partial<typeof pushSubscriptions.$inferInsert> = {}) => db.insert(pushSubscriptions).values({ userId, endpoint: EP(n), p256dh: "p", auth: "a", label: `Device ${n}`, ...over });
let seq = 0;
const note = (userId: string, type: schema.NotificationType = "now_in_theaters", over: Partial<typeof notifications.$inferInsert> = {}) =>
  db
    .insert(notifications)
    .values({ userId, type, mediaType: "movie", tmdbId: 100 + ++seq, payload: { title: `Movie ${seq}`, posterPath: null } as never, ...over })
    .returning()
    .then((r) => r[0]);
const rowOf = async (id: string) => (await db.select().from(notifications).where(eq(notifications.id, id)))[0];

beforeEach(async () => {
  for (const t of [notifications, pushSubscriptions, notificationPrefs, userMutes, friendships, userSettings, schema.user]) await db.delete(t);
  for (const u of ["a", "b", "c"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `h_${u}` }).onConflictDoNothing();
  }
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
});
afterEach(() => vi.restoreAllMocks());

describe("the outbox", () => {
  it("a new notification is pending from the start; a row written with NULL (like every old row) is not", async () => {
    const fresh = await note("a");
    expect(fresh.pushPendingAt).toBeInstanceOf(Date);
    expect(fresh.pushedAt).toBeNull();
    expect((await note("a", "now_in_theaters", { pushPendingAt: null })).pushPendingAt).toBeNull();
  });
});

describe("fan-out", () => {
  it("pushes a notification to every device of the user, nobody else's, once", async () => {
    await device("a", "a1");
    await device("a", "a2");
    await device("b", "b1");
    const n = await note("a");
    await note("c"); // c has no device
    const f = fakeSender();
    const s = await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent.map((x) => x.endpoint).sort()).toEqual([EP("a1"), EP("a2")]);
    expect(f.sent[0].payload).toMatchObject({ title: (n.payload as { title: string }).title, body: "Now in theaters.", tag: `matinee-${n.id}`, url: `/movie/${n.tmdbId}`, unread: 1 });
    expect(s).toMatchObject({ considered: 2, pushed: 1, devices: 2, configured: true });
    const after = await rowOf(n.id);
    expect(after.pushPendingAt).toBeNull();
    expect(after.pushedAt).not.toBeNull();
    // a second run (or a parallel one) sends nothing more
    expect((await deliverPendingPush(db, { send: f.send, now: T0 })).considered).toBe(0);
    expect(f.sent).toHaveLength(2);
  });

  it("claims rows whose pending time has microseconds (Postgres now(); a JS Date only has milliseconds)", async () => {
    await device("a", "a1");
    const n = await note("a");
    await db.execute(sql`update notifications set push_pending_at = (now() - interval '1 minute') + interval '123 microseconds' where id = ${n.id}`);
    const f = fakeSender();
    expect((await deliverPendingPush(db, { send: f.send, now: T0 })).pushed).toBe(1);
    expect(f.sent).toHaveLength(1);
    expect((await rowOf(n.id)).pushPendingAt).toBeNull();
  });

  it("two runners at once never push the same row twice", async () => {
    await device("a", "a1");
    await note("a");
    const f = fakeSender();
    await Promise.all([deliverPendingPush(db, { send: f.send, now: T0 }), deliverPendingPush(db, { send: f.send, now: T0 })]);
    expect(f.sent).toHaveLength(1);
  });

  it("a user without a device gets no push now AND none later when a device shows up (no flood of old news)", async () => {
    const n = await note("a");
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(0);
    expect((await rowOf(n.id)).pushPendingAt).toBeNull();
    await device("a", "a1");
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(0);
  });

  it("`userIds` limits a run to those users", async () => {
    await device("a", "a1");
    await device("b", "b1");
    await note("a");
    const nb = await note("b");
    const f = fakeSender();
    await deliverPendingPush(db, { userIds: ["a"], send: f.send, now: T0 });
    expect(f.sent.map((x) => x.endpoint)).toEqual([EP("a1")]);
    expect((await rowOf(nb.id)).pushPendingAt).not.toBeNull();
    expect((await deliverPendingPush(db, { userIds: [], send: f.send, now: T0 })).considered).toBe(0);
  });

  it("an already-read notification is not pushed", async () => {
    await device("a", "a1");
    await note("a", "now_in_theaters", { readAt: new Date() });
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(0);
  });

  it("news older than two days is dropped, not pushed late", async () => {
    await device("a", "a1");
    const n = await note("a", "now_in_theaters", { pushPendingAt: later(-PUSH_MAX_AGE_MS - 60_000) });
    const f = fakeSender();
    const s = await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(0);
    expect(s.dropped).toBe(1);
    expect((await rowOf(n.id)).pushPendingAt).toBeNull();
  });

  it("more than a few at once become ONE summary push", async () => {
    await device("a", "a1");
    for (let i = 0; i <= BURST_LIMIT; i++) await note("a");
    const f = fakeSender();
    const s = await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].payload).toMatchObject({ title: "Matinee", body: `You have ${BURST_LIMIT + 1} new notifications.`, url: "/notifications", tag: "matinee-summary", unread: BURST_LIMIT + 1 });
    expect(s.summaries).toBe(1);
    expect((await db.select().from(notifications)).every((r) => r.pushPendingAt === null && r.pushedAt !== null)).toBe(true);
  });
});

describe("toggles", () => {
  it("every push carries its notification id (the service worker marks it read on tap); the summary push has none", async () => {
    await device("a", "a1");
    const one = await note("a");
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent[0].payload).toMatchObject({ id: one.id, tag: `matinee-${one.id}` });
    for (let i = 0; i < BURST_LIMIT + 1; i++) await note("a");
    const g = fakeSender();
    await deliverPendingPush(db, { send: g.send, now: T0 });
    expect(g.sent).toHaveLength(1);
    expect(g.sent[0].payload).toMatchObject({ url: "/notifications", tag: "matinee-summary" });
    expect(g.sent[0].payload.id).toBeUndefined();
  });

  it("In-app off = no push for that type (even if its Push switch is on); other types still push", async () => {
    await device("a", "a1");
    await setNotificationPref(db, "a", "now_in_theaters", false);
    const off = await note("a", "now_in_theaters");
    const on = await note("a", "now_streaming", { payload: { title: "S", posterPath: null, services: ["Hulu"] } as never });
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent.map((x) => x.payload.title)).toEqual(["S"]);
    expect(await rowOf(off.id)).toMatchObject({ pushPendingAt: null, pushedAt: null }); // never pushed
    expect((await rowOf(on.id)).pushedAt).not.toBeNull();
  });

  it("Push off for one type: the notification still exists in the bell (unread), but is not pushed; other types push", async () => {
    await device("a", "a1");
    expect(await setPushPref(db, "a", "now_in_theaters", false)).toBe(true);
    const quiet = await note("a", "now_in_theaters");
    const loud = await note("a", "now_streaming", { payload: { title: "S", posterPath: null, services: ["Hulu"] } as never });
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent.map((x) => x.payload.title)).toEqual(["S"]);
    expect(await rowOf(quiet.id)).toMatchObject({ pushPendingAt: null, pushedAt: null, readAt: null });
    expect((await rowOf(loud.id)).pushedAt).not.toBeNull();
    // switching it back on later does not send the old one
    await setPushPref(db, "a", "now_in_theaters", true);
    const g = fakeSender();
    await deliverPendingPush(db, { send: g.send, now: T0 });
    expect(g.sent).toEqual([]);
  });

  it("the global push switch off: nothing is pushed to any device, the rows stay unread, per-type In-app / Push choices are untouched; other users still push", async () => {
    await device("a", "a1");
    await device("a", "a2");
    await device("b", "b1");
    await setPushPref(db, "a", "now_streaming", false);
    await setNotificationPref(db, "a", "friend_request", false);
    await setGlobalPush(db, "a", false);
    const mine = await note("a", "now_in_theaters");
    await note("b", "now_in_theaters");
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent.map((x) => x.endpoint)).toEqual([EP("b1")]);
    expect(await rowOf(mine.id)).toMatchObject({ pushPendingAt: null, pushedAt: null, readAt: null });
    const prefs = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, "a"));
    expect(prefs.map((p) => [p.type, p.enabled, p.pushEnabled]).sort()).toEqual([["friend_request", false, true], ["now_streaming", true, false]]);
    // and back on: new notifications push again
    await setGlobalPush(db, "a", true);
    await note("a", "now_in_theaters");
    const g = fakeSender();
    await deliverPendingPush(db, { send: g.send, now: T0 });
    expect(g.sent.map((x) => x.endpoint).sort()).toEqual([EP("a1"), EP("a2")]);
  });

  it("a burst only counts the rows push is allowed for (the summary says how many will pop up)", async () => {
    await device("a", "a1");
    await setPushPref(db, "a", "now_in_theaters", false);
    for (let i = 0; i < BURST_LIMIT + 2; i++) await note("a", "now_in_theaters"); // quiet
    for (let i = 0; i < BURST_LIMIT; i++) await note("a", "now_streaming", { payload: { title: `S${i}`, posterPath: null, services: ["Hulu"] } as never });
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent.map((x) => x.payload.title).sort()).toEqual(["S0", "S1", "S2"]); // exactly BURST_LIMIT: no summary
  });

  it("a type that was never touched pushes by default", async () => {
    await device("a", "a1");
    await note("a");
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(1);
  });

  it("removing a device (the per-device switch) stops pushes to it only", async () => {
    await device("a", "a1");
    await device("a", "a2");
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, EP("a1")));
    await note("a");
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent.map((x) => x.endpoint)).toEqual([EP("a2")]);
  });
});

describe("failures and cleanup", () => {
  it("404 and 410 from the push service delete that device; the others still get it", async () => {
    await device("a", "gone");
    await device("a", "missing");
    await device("a", "ok");
    await note("a");
    const f = fakeSender({ [EP("gone")]: 410, [EP("missing")]: 404 });
    const s = await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(s).toMatchObject({ devices: 1, removed: 2, pushed: 1 });
    expect((await db.select().from(pushSubscriptions)).map((r) => r.endpoint)).toEqual([EP("ok")]);
  });

  it("success records last_success_at and clears earlier failures", async () => {
    await device("a", "a1", { failureCount: 2, lastFailureAt: later(-3_600_000 * 24) });
    await note("a");
    await deliverPendingPush(db, { send: fakeSender().send, now: T0 });
    expect((await db.select().from(pushSubscriptions))[0]).toMatchObject({ failureCount: 0, lastFailureAt: null, lastSuccessAt: T0 });
  });

  it("a failing device (5xx) counts up and the notification is retried on the next run; a working one is unaffected", async () => {
    await device("a", "bad");
    const n = await note("a");
    const f = fakeSender({ [EP("bad")]: 503 });
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect((await db.select().from(pushSubscriptions))[0]).toMatchObject({ failureCount: 1 });
    expect((await rowOf(n.id)).pushPendingAt).not.toBeNull(); // nobody accepted it: kept for a retry
    // inside the back-off window the device is skipped (not even tried)
    const before = f.sent.length;
    await deliverPendingPush(db, { send: f.send, now: later(60_000) });
    expect(f.sent.length).toBe(before);
    // after the window it recovers and the retry goes out
    f.statuses[EP("bad")] = 201;
    await deliverPendingPush(db, { send: f.send, now: later(PUSH_BACKOFF_BASE_MS + 60_000) });
    expect(f.sent.length).toBe(before + 1);
    expect((await rowOf(n.id)).pushPendingAt).toBeNull();
    expect((await db.select().from(pushSubscriptions))[0].failureCount).toBe(0);
  });

  it("after repeated failures the device is dropped (back-off in between)", async () => {
    await device("a", "bad", { failureCount: PUSH_MAX_FAILURES - 1, lastFailureAt: later(-86_400_000) });
    await note("a");
    const f = fakeSender({ [EP("bad")]: 500 });
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(await db.select().from(pushSubscriptions)).toHaveLength(0);
  });

  it("back-off doubles with every failure and is capped at a day", () => {
    const t = T0;
    expect(inBackoff(0, null, t)).toBe(false);
    expect(inBackoff(1, later(-PUSH_BACKOFF_BASE_MS + 1000, t), t)).toBe(true);
    expect(inBackoff(1, later(-PUSH_BACKOFF_BASE_MS - 1000, t), t)).toBe(false);
    expect(inBackoff(2, later(-PUSH_BACKOFF_BASE_MS - 1000, t), t)).toBe(true);
    expect(inBackoff(30, later(-86_400_000 - 1000, t), t)).toBe(false);
  });
});

describe("bundles are throttled", () => {
  const bundle = async (users = "a") =>
    note(users, "friend_review", { mediaType: "movie", tmdbId: 0, dedupeKey: "2026-03-01", payload: { entries: [{ userId: "b", kind: "movie", tmdbId: 1, season: null, episode: null, title: "Oppenheimer", label: null, posterPath: null, rating: null, at: T0.toISOString() }] } as never });
  const befriend = async () => {
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" });
  };

  it("pushes the first time, then waits while the bundle keeps growing, then sends one push with the latest content", async () => {
    await befriend();
    await device("a", "a1");
    const n = await bundle();
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].payload).toMatchObject({ title: "Friends’ reviews", body: expect.stringContaining("reviewed Oppenheimer") });

    // a new review an hour later: pending again, but pushed within the last 3 hours -> waits
    await db.update(notifications).set({ pushPendingAt: later(3_600_000), readAt: null }).where(eq(notifications.id, n.id));
    const s1 = await deliverPendingPush(db, { send: f.send, now: later(3_600_000) });
    expect(s1.waiting).toBe(1);
    expect(f.sent).toHaveLength(1);
    expect((await rowOf(n.id)).pushPendingAt).not.toBeNull();

    // past the throttle window: one push with the latest content
    const s2 = await deliverPendingPush(db, { send: f.send, now: later(BUNDLE_PUSH_THROTTLE_MS + 60_000) });
    expect(s2.pushed).toBe(1);
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1].payload.tag).toBe(f.sent[0].payload.tag); // same tag: it replaces the earlier banner
    expect((await rowOf(n.id)).pushPendingAt).toBeNull();
  });

  it("non-bundle types are not throttled", async () => {
    await device("a", "a1");
    const n = await note("a");
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    await db.update(notifications).set({ pushPendingAt: later(60_000) }).where(eq(notifications.id, n.id));
    await deliverPendingPush(db, { send: f.send, now: later(120_000) });
    expect(f.sent).toHaveLength(2);
  });

  it("a review bundle by someone you muted (or no longer friends with) is not pushed: the bell's own privacy rules apply", async () => {
    await befriend();
    await device("a", "a1");
    await db.insert(userMutes).values({ userId: "a", mutedUserId: "b" });
    const n = await bundle();
    const f = fakeSender();
    await deliverPendingPush(db, { send: f.send, now: T0 });
    expect(f.sent).toHaveLength(0);
    expect((await rowOf(n.id)).pushPendingAt).toBeNull();
  });
});

describe("without VAPID keys", () => {
  it("does nothing, never throws, leaves everything pending (so it goes out once the keys exist)", async () => {
    await device("a", "a1");
    const n = await note("a");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = await deliverPendingPush(db);
    expect(s).toMatchObject({ configured: false, pushed: 0 });
    expect((await rowOf(n.id)).pushPendingAt).not.toBeNull();
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
    expect(await sendTestPush(db, "a")).toMatchObject({ configured: false, sent: 0 });
  });

  it("a delivery crash is swallowed (the request or sync job never fails because of push)", async () => {
    await device("a", "a1");
    await note("a");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await deliverPendingPush(db, {
      send: async () => {
        throw new Error("boom");
      },
      now: T0,
    });
    expect(s.pushed).toBe(0);
    expect(err).toHaveBeenCalled();
  });
});

describe("send test notification", () => {
  it("goes to every device of the user and to nobody else", async () => {
    await device("a", "a1");
    await device("a", "a2");
    await device("b", "b1");
    const f = fakeSender();
    const r = await sendTestPush(db, "a", { send: f.send, now: T0 });
    expect(r).toMatchObject({ sent: 2, configured: true });
    expect(f.sent.map((x) => x.endpoint).sort()).toEqual([EP("a1"), EP("a2")]);
    expect(f.sent[0].payload).toMatchObject({ tag: "matinee-test", url: "/settings/notifications" });
  });
});
