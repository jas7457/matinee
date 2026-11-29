import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { notifyNowInTheaters, notifyNowStreaming } from "../sync/watchlist";
import type { SyncDb } from "../sync/run";
import { makeDb } from "../test/tv-helpers";
import { respondToRequest, sendFriendRequest } from "./friends";
import { addDays, todayUS } from "./format";
import { addItems, createList, joinList } from "./lists";
import { disabledTypes, enabledRows, getNotificationSettings, isEnabled, pushAllowed, pushOffTypes, pushOffUsers, setGlobalPush, setNotificationPref, setPushPref } from "./notification-prefs";
import { isNotificationType, NOTIFICATION_TYPES } from "./notification-types";

const { notifications, userTitles, movies, user, userSettings, friendships, lists, collections } = schema;

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("notif-prefs");
});
beforeEach(async () => {
  for (const t of [notifications, userTitles, friendships, lists, collections, movies, userSettings, schema.notificationPrefs, user]) await db.delete(t);
  for (const id of ["a", "b", "c"]) {
    await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@x.example` });
    await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
  }
});
const types = async () => (await db.select().from(notifications)).map((n) => `${n.userId}:${n.type}`).sort();

describe("global notification settings", () => {
  it("every type in the settings is a known notification type, default on", async () => {
    expect(NOTIFICATION_TYPES).toHaveLength(13);
    expect(isNotificationType("tv_new_episodes")).toBe(true);
    expect(isNotificationType("nope")).toBe(false);
    expect(isNotificationType("series_new_part")).toBe(false); // removed
    expect(isNotificationType("series_part_arrived")).toBe(false);
    expect(await isEnabled(db, "a", "now_streaming")).toBe(true);
    await setNotificationPref(db, "a", "now_streaming", false);
    expect(await isEnabled(db, "a", "now_streaming")).toBe(false);
    expect(await isEnabled(db, "b", "now_streaming")).toBe(true);
    expect([...(await disabledTypes(db, ["a", "b"])).entries()]).toEqual([["a", new Set(["now_streaming"])]]);
    expect(await enabledRows(db, [{ userId: "a" }, { userId: "b" }], "now_streaming")).toEqual([{ userId: "b" }]);
    await setNotificationPref(db, "a", "now_streaming", true);
    const settings = await getNotificationSettings(db, "a");
    expect(settings.groups[1].items[0]).toEqual({ type: "now_streaming", label: "Now streaming", hint: expect.any(String), enabled: true, push: true }); // In-app and Push are separate flags
    expect(settings.groups[1].items.map((i) => i.type)).toEqual(["now_streaming", "now_in_theaters", "departure_soon"]);
  });
});

describe("movie notifications respect the global toggles", () => {
  const waiting = async () => {
    await db.insert(movies).values({ tmdbId: 1, title: "One", sortTitle: "one", isAvailable: true });
    for (const u of ["a", "b"]) await db.insert(userTitles).values({ userId: u, mediaType: "movie", tmdbId: 1, status: "want_to_watch", availableAtAdd: false });
  };

  it("now streaming: switched off = no notification, but the title counts as announced (no flood when switched on later)", async () => {
    await waiting();
    await setNotificationPref(db, "a", "now_streaming", false);
    expect(await notifyNowStreaming(db)).toBe(1);
    expect(await types()).toEqual(["b:now_streaming"]);
    const rows = await db.select().from(userTitles);
    expect(rows.every((r) => r.notifiedAt !== null)).toBe(true);
    await setNotificationPref(db, "a", "now_streaming", true);
    expect(await notifyNowStreaming(db)).toBe(0);
  });

  it("now in theaters", async () => {
    const now = new Date();
    const opened = addDays(todayUS(now), -1);
    await db.insert(movies).values({ tmdbId: 2, title: "Two", sortTitle: "two", usTheatricalDate: opened, isAvailable: false });
    const saved = new Date(Date.now() - 5 * 86_400_000);
    for (const u of ["a", "b"]) await db.insert(userTitles).values({ userId: u, mediaType: "movie", tmdbId: 2, status: "want_to_watch", addedAt: saved, statusChangedAt: saved });
    await setNotificationPref(db, "b", "now_in_theaters", false);
    expect(await notifyNowInTheaters(db, now)).toBe(1);
    expect(await types()).toEqual(["a:now_in_theaters"]);
  });
});

describe("social notifications respect the recipient's toggles", () => {
  it("friend requests and acceptances", async () => {
    await setNotificationPref(db, "b", "friend_request", false);
    await sendFriendRequest(db, "a", "b_user");
    await sendFriendRequest(db, "c", "a_user");
    expect(await types()).toEqual(["a:friend_request"]);
    await setNotificationPref(db, "c", "friend_accepted", false);
    await respondToRequest(db, "a", "c_user", true); // c switched "accepted" off: no notification for c
    await respondToRequest(db, "b", "a_user", true); // b accepts a's request: a is notified
    expect((await types()).filter((t) => t.endsWith("friend_accepted"))).toEqual(["a:friend_accepted"]);
  });

  it("list joined / movies added", async () => {
    await db.insert(movies).values([1, 2].map((n) => ({ tmdbId: n, title: `M${n}`, sortTitle: `m${n}` })));
    const { slug } = await createList(db, "a", { name: "Night", collaborative: true });
    const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
    await setNotificationPref(db, "a", "list_joined", false);
    await joinList(db, "b", { slug, token: row.shareToken });
    expect(await types()).toEqual([]);
    await addItems(db, "b", { slug, tmdbIds: [1] }, async () => "ok");
    expect(await types()).toEqual(["a:list_items_added"]);
    await db.delete(notifications);
    await setNotificationPref(db, "a", "list_items_added", false);
    await addItems(db, "b", { slug, tmdbIds: [2] }, async () => "ok");
    expect(await types()).toEqual([]);
  });
});

describe("notifications_unique keeps its meaning", () => {
  it("old types: still once per user, type and title; keyed TV types: once per key", async () => {
    const base = { userId: "a", mediaType: "movie" as const, tmdbId: 5, payload: { title: "x", posterPath: null, services: [] } };
    expect((await db.insert(notifications).values({ ...base, type: "now_streaming" }).onConflictDoNothing().returning()).length).toBe(1);
    expect((await db.insert(notifications).values({ ...base, type: "now_streaming" }).onConflictDoNothing().returning()).length).toBe(0);
    const tv = { userId: "a", mediaType: "tv" as const, tmdbId: 5, type: "tv_new_episodes" as const, payload: { showName: "S", posterPath: null, season: 1, kind: "episode" as const, first: 1, last: 1, count: 1, total: 8, part: null, parts: null, date: "2026-01-01" } };
    const ins = (key: string | null) => db.insert(notifications).values({ ...tv, dedupeKey: key }).onConflictDoNothing().returning();
    expect((await ins("S1-2026-01-01")).length).toBe(1);
    expect((await ins("S1-2026-01-01")).length).toBe(0);
    expect((await ins("S1-2026-01-08")).length).toBe(1);
    expect((await ins(null)).length).toBe(1); // unkeyed rows keep the old once-per-title rule
    expect((await ins(null)).length).toBe(0);
  });
});

describe("separate In-app and Push settings", () => {
  const item = async (userId: string, type: string) => (await getNotificationSettings(db, userId)).groups.flatMap((g) => g.items).find((i) => i.type === type)!;

  it("defaults: everything on for In-app, Push and the global switch (existing users keep today's behaviour)", async () => {
    const s = await getNotificationSettings(db, "a");
    expect(s.pushEnabled).toBe(true);
    const items = s.groups.flatMap((g) => g.items);
    expect(items).toHaveLength(NOTIFICATION_TYPES.length);
    expect(items.every((i) => i.enabled && i.push)).toBe(true);
    // an old row (made by the single switch, push_enabled left at its default) reads as In-app off, Push on-but-moot
    await setNotificationPref(db, "a", "now_streaming", false);
    expect(await item("a", "now_streaming")).toMatchObject({ enabled: false, push: true });
  });

  it("In-app and Push are independent: Push off leaves In-app on (the bell still gets it) and the sender still creates the notification", async () => {
    expect(await setPushPref(db, "a", "friend_request", false)).toBe(true);
    expect(await item("a", "friend_request")).toMatchObject({ enabled: true, push: false });
    expect(await isEnabled(db, "a", "friend_request")).toBe(true);
    await sendFriendRequest(db, "b", "a_user");
    expect(await types()).toEqual(["a:friend_request"]);
    expect([...(await pushOffTypes(db, ["a", "b"])).entries()]).toEqual([["a", new Set(["friend_request"])]]);
  });

  it("Push can't be switched ON while In-app is off (nothing changes); In-app coming back restores the remembered Push choice", async () => {
    await setNotificationPref(db, "a", "now_streaming", false);
    expect(await setPushPref(db, "a", "now_streaming", true)).toBe(false);
    expect(await setPushPref(db, "a", "now_streaming", false)).toBe(true); // off is always allowed
    await setNotificationPref(db, "a", "now_streaming", true);
    expect(await item("a", "now_streaming")).toMatchObject({ enabled: true, push: false });
    await setNotificationPref(db, "a", "list_joined", true);
    await setPushPref(db, "a", "list_joined", true);
    await setNotificationPref(db, "a", "list_joined", false);
    await setNotificationPref(db, "a", "list_joined", true);
    expect(await item("a", "list_joined")).toMatchObject({ enabled: true, push: true });
  });

  it("the global push switch is stored in user_settings, touches no per-type choice, and creates the row for a user without one", async () => {
    await setPushPref(db, "a", "friend_request", false);
    await setNotificationPref(db, "a", "list_joined", false);
    await setGlobalPush(db, "a", false);
    expect((await getNotificationSettings(db, "a")).pushEnabled).toBe(false);
    expect(await pushOffUsers(db, ["a", "b", "c"])).toEqual(new Set(["a"]));
    expect(await item("a", "friend_request")).toMatchObject({ enabled: true, push: false });
    expect(await item("a", "list_joined")).toMatchObject({ enabled: false });
    await setGlobalPush(db, "a", true);
    expect((await getNotificationSettings(db, "a")).pushEnabled).toBe(true);
    await db.delete(userSettings).where(eq(userSettings.userId, "c"));
    await setGlobalPush(db, "c", false);
    expect(await pushOffUsers(db, ["c"])).toEqual(new Set(["c"]));
  });

  it("pushAllowed needs all three", () => {
    expect(pushAllowed({ global: true, inApp: true, push: true })).toBe(true);
    for (const off of ["global", "inApp", "push"] as const) expect(pushAllowed({ global: true, inApp: true, push: true, [off]: false })).toBe(false);
  });
});
