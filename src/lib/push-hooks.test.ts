/** Request-time notifications (friend request / accepted, list joined / items added) push through the one central function, after the insert. web-push is mocked. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import type { SyncDb } from "../sync/run";
import { makeDb, mkUser } from "../test/tv-helpers";
import { respondToRequest, sendFriendRequest } from "./friends";
import { addItems, createList, joinList } from "./lists";
import { setNotificationPref, setPushPref } from "./notification-prefs";

const wp = vi.hoisted(() => ({ sendNotification: vi.fn() }));
vi.mock("web-push", () => wp);

const { notifications, pushSubscriptions, userSettings, friendships, lists, listItems, listCollaborators, movies } = schema;
let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("push-hooks");
});
const bodies = () => wp.sendNotification.mock.calls.map((c) => ({ endpoint: c[0].endpoint as string, ...JSON.parse(c[1] as string) }));

beforeEach(async () => {
  for (const t of [notifications, pushSubscriptions, listItems, listCollaborators, lists, friendships, movies, userSettings, schema.notificationPrefs, schema.user]) await db.delete(t);
  for (const u of ["a", "b"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `${u}_user` }).onConflictDoNothing();
    await db.insert(pushSubscriptions).values({ userId: u, endpoint: `https://fcm.googleapis.com/fcm/send/${u}`, p256dh: "p", auth: "a" });
  }
  await db.insert(movies).values({ tmdbId: 1, title: "One", sortTitle: "one" });
  wp.sendNotification.mockReset();
  wp.sendNotification.mockResolvedValue({ statusCode: 201 });
  process.env.VAPID_PRIVATE_KEY = "priv";
  process.env.VAPID_SUBJECT = "mailto:admin@example.com";
});
afterEach(() => {
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
});

describe("friend and list notifications push", () => {
  it("friend request → push to the addressee (only), accepted → push to the requester", async () => {
    await sendFriendRequest(db as never, "a", "b_user");
    expect(bodies()).toMatchObject([{ endpoint: "https://fcm.googleapis.com/fcm/send/b", title: "Friend request", body: "a sent you a friend request.", url: "/friends?tab=requests" }]);
    wp.sendNotification.mockClear();
    await respondToRequest(db as never, "b", "a_user", true);
    expect(bodies()).toMatchObject([{ endpoint: "https://fcm.googleapis.com/fcm/send/a", title: "Friend request accepted", url: "/u/b_user" }]);
  });

  it("the bell toggle off = no notification and no push; the Push channel off = bell only, no push", async () => {
    await setNotificationPref(db as never, "b", "friend_request", false);
    await sendFriendRequest(db as never, "a", "b_user");
    expect(await db.select().from(notifications)).toHaveLength(0);
    expect(wp.sendNotification).not.toHaveBeenCalled();

    await setNotificationPref(db as never, "b", "friend_request", true);
    await setPushPref(db as never, "b", "friend_request", false);
    await db.delete(friendships);
    await sendFriendRequest(db as never, "a", "b_user");
    expect(await db.select().from(notifications)).toHaveLength(1);
    expect(wp.sendNotification).not.toHaveBeenCalled();
  });

  it("without VAPID keys the request still works, nothing is sent, and the row stays pending for the sync's delivery step", async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    await sendFriendRequest(db as never, "a", "b_user");
    expect(wp.sendNotification).not.toHaveBeenCalled();
    expect((await db.select().from(notifications))[0].pushPendingAt).not.toBeNull();
  });

  it("a push service failure never breaks the request", async () => {
    wp.sendNotification.mockRejectedValue(Object.assign(new Error("down"), { statusCode: 503 }));
    await expect(sendFriendRequest(db as never, "a", "b_user")).resolves.toMatchObject({ state: "outgoing" });
  });

  it("list joined → push to the owner; added movies → one push, a second add in the same hour re-pends the same row (throttled for bundles)", async () => {
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" });
    const { slug } = await createList(db as never, "a", { name: "Movie night", visibility: "public", collaborative: true });
    const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
    await joinList(db as never, "b", { slug, token: row.shareToken as string });
    expect(bodies()).toMatchObject([{ endpoint: "https://fcm.googleapis.com/fcm/send/a", title: "Movie night", body: "b joined your list.", url: `/l/${slug}` }]);
    wp.sendNotification.mockClear();

    const ok = async () => "ok" as const;
    await addItems(db as never, "b", { slug, tmdbIds: [1] }, ok);
    expect(bodies()).toMatchObject([{ title: "Movie night", body: "b added a movie." }]);
    const [added] = await db.select().from(notifications).where(eq(notifications.type, "list_items_added"));
    expect(added.pushedAt).not.toBeNull();
    // a second add inside the hour grows the same row, pending again, but it was pushed moments ago: no second push yet
    wp.sendNotification.mockClear();
    await db.insert(movies).values({ tmdbId: 2, title: "Two", sortTitle: "two" });
    await addItems(db as never, "b", { slug, tmdbIds: [2] }, ok);
    expect(wp.sendNotification).not.toHaveBeenCalled();
    const [grown] = await db.select().from(notifications).where(eq(notifications.type, "list_items_added"));
    expect(grown.pushPendingAt).not.toBeNull();
    expect((grown.payload as schema.ListPayload).count).toBe(2);
  });
});
