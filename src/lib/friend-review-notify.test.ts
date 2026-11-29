import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { addDays, todayUS } from "./format";
import { friendReviewText, entryName, type ReviewWrite } from "./friend-review";
import { dropAuthorFromBundles } from "./friend-review-bundles";
import { notifyFriendsOfReview, reviewRecipients } from "./friend-review-notify";
import { blockUser, muteFriend, removeFriend } from "./friends";
import { listNotifications } from "./notifications";
import { setNotificationPref } from "./notification-prefs";
import { readShowSeasons } from "../sync/tv-seasons";
import { setReview } from "./titles";
import { reviewEpisode, reviewSeason } from "./tv-reviews";

// web push is mocked: the new-review hook pushes through the central delivery (only when VAPID keys are set).
const wp = vi.hoisted(() => ({ sendNotification: vi.fn() }));
vi.mock("web-push", () => wp);

const { notifications, friendships, userBlocks, userMutes, userSettings, userTitles, userEpisodeRatings, userEpisodeWatches, userSeasonReviews, notificationPrefs, showEpisodes, showSeasons, shows, movies } = schema;
const day = (n: number) => addDays(todayUS(), n);
// Noon in New York today: the seeded episodes (days before today) have aired, and a few hours later is still the same US day.
const T0 = new Date(`${todayUS()}T17:00:00Z`);
const hours = (h: number, from = T0) => new Date(from.getTime() + h * 3_600_000);

let db: SyncDb;
const fetchMovie = async () => {};
const as = (u: string, now: Date) => (w: ReviewWrite) => notifyFriendsOfReview(db as never, u, w, now).then(() => undefined);
const movieReview = (u: string, text: string, visibility: string, now = T0, id = 1) => setReview(db as never, u, { tmdbId: id, mediaType: "movie", text, visibility }, fetchMovie as never, now, as(u, now));
const epReview = (u: string, ep: number, text: string, visibility: string, now = T0) =>
  reviewEpisode(db as never, u, { showId: 1, season: 1, episode: ep, text, visibility }, { now, getSeasons: (d: never, id: number) => readShowSeasons(d, id), afterWrite: as(u, now) } as never);
const seasonReview = (u: string, text: string, visibility: string, now = T0) =>
  reviewSeason(db as never, u, { showId: 1, season: 1, text, visibility }, { now, getSeasons: (d: never, id: number) => readShowSeasons(d, id), afterWrite: as(u, now) } as never);
const bundles = (u: string) => db.select().from(notifications).where(and(eq(notifications.userId, u), eq(notifications.type, "friend_review")));
const friend = (a: string, b: string) => db.insert(friendships).values({ requesterId: a, addresseeId: b, status: "accepted" });
const entries = async (u: string) => ((await bundles(u))[0]?.payload as schema.FriendReviewPayload | undefined)?.entries ?? [];

beforeAll(async () => {
  db = await makeDb("friend-review");
});
beforeEach(async () => {
  for (const t of [notifications, userMutes, notificationPrefs, userBlocks, friendships, userEpisodeRatings, userEpisodeWatches, userSeasonReviews, userTitles, showEpisodes, showSeasons, shows, movies, userSettings, schema.user]) await db.delete(t);
  // a, a2 = authors; b, c = their friends; d = stranger.
  for (const u of ["a", "a2", "b", "c", "d"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `h_${u}` }).onConflictDoNothing();
  }
  await friend("a", "b");
  await friend("c", "a");
  await friend("a2", "b");
  await db.insert(movies).values({ tmdbId: 1, title: "Oppenheimer", sortTitle: "oppenheimer", isAvailable: true });
  await mkShow(db, 1, { name: "The Bear" });
  await seedSeasons(db, 1, { 1: [day(-30), day(-23), day(-16)] });
});

describe("friend_review bundling", () => {
  it("one row per recipient per day: the day's reviews land in the same row, newest first, marked unread again", async () => {
    await movieReview("a", "Great", "friends", T0);
    expect(await bundles("b")).toHaveLength(1);
    expect(await bundles("c")).toHaveLength(1);
    await db.update(notifications).set({ readAt: T0 }).where(eq(notifications.type, "friend_review"));
    await epReview("a", 2, "Nice ep", "public", hours(2));
    await seasonReview("a", "Strong season", "friends", hours(3));
    const rows = await bundles("b");
    expect(rows).toHaveLength(1);
    expect(rows[0].readAt).toBeNull();
    expect(rows[0].dedupeKey).toBe(todayUS(T0));
    expect((await entries("b")).map((e) => [e.kind, e.tmdbId, e.season, e.episode])).toEqual([["movie", 1, null, null], ["episode", 1, 1, 2], ["season", 1, 1, null]]);
    // The payload carries no review text.
    expect(JSON.stringify(rows[0].payload)).not.toMatch(/Great|Nice ep|Strong season/);
    // …and no TMDB data either (title, episode name, poster): the bell looks the current title up by id.
    for (const e of await entries("b")) for (const k of ["title", "label", "posterPath"]) expect(e).not.toHaveProperty(k);
  });

  it("other authors join the same bundle (“Sarah and Tom posted reviews”); the next day starts a new one", async () => {
    await movieReview("a", "Great", "friends", T0);
    await movieReview("a2", "Fine", "public", hours(1));
    expect(await bundles("b")).toHaveLength(1);
    const items = await listNotifications(db as never, "b");
    expect(items).toHaveLength(1);
    const it = items[0];
    expect(it.type).toBe("friend_review");
    if (it.type !== "friend_review") throw new Error();
    expect(it.authors.map((x) => x.handle)).toEqual(["h_a2", "h_a"]);
    expect(friendReviewText(it.authors.map((x) => x.name), it.entries.map((e) => ({ name: entryName(e), rating: e.rating })))).toEqual({ lead: "a2 and a", rest: " posted reviews: Oppenheimer and Oppenheimer" });
    await epReview("a", 1, "Next day", "friends", hours(30));
    expect(await bundles("b")).toHaveLength(2);
    expect((await bundles("c")).length).toBe(2);
  });

  it("the same review edited much later replaces its entry and counts once", async () => {
    await movieReview("a", "First", "friends", T0);
    await movieReview("a", "Edited a minute later", "friends", hours(0.02)); // a quiet edit: nothing new
    expect((await entries("b"))[0].at).toBe(T0.toISOString());
    await movieReview("a", "Edited two days later", "friends", hours(48));
    const all = await bundles("b");
    expect(all).toHaveLength(2); // the new day's bundle
    expect((await entries("b")).filter((e) => e.kind === "movie")).toHaveLength(1);
  });

  it("edits within 24 h are not news (and don't bump the bundle); a private review never is; sharing it later is", async () => {
    await movieReview("a", "Draft", "private", T0);
    expect(await bundles("b")).toHaveLength(0);
    await movieReview("a", "Draft", "friends", hours(1)); // private → shared: news
    expect(await bundles("b")).toHaveLength(1);
    await db.update(notifications).set({ readAt: hours(2) }).where(eq(notifications.type, "friend_review"));
    await movieReview("a", "Draft, fixed", "friends", hours(3)); // quiet edit
    expect((await bundles("b"))[0].readAt).not.toBeNull();
  });

  it("only friends who may read it: not a stranger, not someone who blocked or muted the author, not with the toggle off", async () => {
    await friend("a", "d").then(() => db.delete(friendships).where(eq(friendships.addresseeId, "d"))); // d is not a friend
    expect(await reviewRecipients(db as never, "a")).toEqual(expect.arrayContaining(["b", "c"]));
    await muteFriend(db as never, "b", "h_a");
    await setNotificationPref(db as never, "c", "friend_review", false);
    expect(await reviewRecipients(db as never, "a")).toEqual([]);
    await movieReview("a", "Great", "public", T0);
    expect(await db.select().from(notifications)).toHaveLength(0);
    // switching the toggle back on / unmuting brings them back for the next review
    await setNotificationPref(db as never, "c", "friend_review", true);
    await db.delete(userMutes);
    await epReview("a", 1, "Another", "friends", hours(1));
    expect((await db.select().from(notifications)).map((n) => n.userId).sort()).toEqual(["b", "c"]);
  });

  it("a block either way keeps the review out of the bell (and blocking removes what is already there)", async () => {
    await movieReview("a", "Great", "friends", T0);
    expect(await bundles("b")).toHaveLength(1);
    await blockUser(db as never, "b", "h_a");
    expect(await bundles("b")).toHaveLength(0); // dropped from b's bundles
    expect(await bundles("c")).toHaveLength(1); // c unaffected
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" }); // (even if they were friends again)
    expect(await reviewRecipients(db as never, "a")).not.toContain("b");
  });

  it("making a shared review private, or deleting it, takes it back out of the bell", async () => {
    await movieReview("a", "One", "friends", T0);
    await epReview("a", 1, "Two", "friends", hours(1));
    expect(await entries("b")).toHaveLength(2);
    await movieReview("a", "One", "private", hours(2));
    expect((await entries("b")).map((e) => e.kind)).toEqual(["episode"]);
    await epReview("a", 1, "", "friends", hours(3)); // deleted
    expect(await bundles("b")).toHaveLength(0); // an empty bundle goes
    expect(await bundles("c")).toHaveLength(0);
  });

  it("muting or unfriending removes that author from the recipient's bundles; the list also filters at read time", async () => {
    await movieReview("a", "One", "friends", T0);
    await movieReview("a2", "Two", "friends", hours(1));
    expect(await entries("b")).toHaveLength(2);
    await muteFriend(db as never, "b", "h_a");
    expect((await entries("b")).map((e) => e.userId)).toEqual(["a2"]);
    // A stale entry (inserted behind our back) of a muted author is still not shown.
    await db.update(notifications).set({ payload: { entries: [...(await entries("b")), { userId: "a", kind: "movie", tmdbId: 1, season: null, episode: null, title: "Oppenheimer", label: null, posterPath: null, rating: 8, at: hours(2).toISOString() }] } }).where(eq(notifications.userId, "b"));
    const it = (await listNotifications(db as never, "b"))[0];
    if (it.type !== "friend_review") throw new Error();
    expect(it.authors.map((x) => x.handle)).toEqual(["h_a2"]);
    await removeFriend(db as never, "b", "h_a2");
    expect((await entries("b")).map((e) => e.userId)).toEqual(["a"]); // only the stale entry is left…
    expect(await listNotifications(db as never, "b")).toEqual([]); // …and the list never shows it (a muted author)
    await dropAuthorFromBundles(db as never, "b", "a"); // idempotent
  });

  it("stars show only when the author lets friends see ratings; links go where the review lives", async () => {
    await db.insert(userTitles).values({ userId: "a", mediaType: "movie", tmdbId: 1, status: "watched", rating: 18 });
    await movieReview("a", "Great", "friends", T0);
    await epReview("a", 2, "Ep", "friends", hours(1));
    let it = (await listNotifications(db as never, "b"))[0];
    if (it.type !== "friend_review") throw new Error();
    expect(it.entries.map((e) => [e.href, e.rating])).toEqual([["/tv/1?season=1#seasons", null], ["/movie/1", 18]]);
    await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "a"));
    it = (await listNotifications(db as never, "b"))[0];
    if (it.type !== "friend_review") throw new Error();
    expect(it.entries.every((e) => e.rating === null)).toBe(true);
  });

  it("an author without a handle, or a failing write path, never breaks the save", async () => {
    await db.update(userSettings).set({ handle: null }).where(eq(userSettings.userId, "a"));
    await expect(movieReview("a", "Great", "friends", T0)).resolves.toBeUndefined();
    expect(await db.select().from(notifications)).toHaveLength(0);
    expect(await notifyFriendsOfReview(db as never, "a", { ref: { kind: "movie", tmdbId: 999 }, prev: null }, T0)).toBe(0); // no such review
  });

  it("the bundle keeps the latest 30 entries", async () => {
    await db.insert(movies).values(Array.from({ length: 35 }, (_, i) => ({ tmdbId: 100 + i, title: `M${i}`, sortTitle: `m${i}`, isAvailable: true })));
    for (let i = 0; i < 35; i++) await movieReview("a", `r${i}`, "friends", hours(i / 100), 100 + i);
    const es = await entries("b");
    expect(es).toHaveLength(30);
    expect(es.some((e) => e.tmdbId === 134)).toBe(true);
    expect(es.some((e) => e.tmdbId === 100)).toBe(false);
  });
});

describe("web push of friends' reviews", () => {
  afterEach(() => {
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  });
  const sent = () => wp.sendNotification.mock.calls.map((c) => ({ endpoint: c[0].endpoint as string, ...JSON.parse(c[1] as string) }));

  it("a friend's review pushes the day's bundle to friends with a device; a growing bundle waits (throttle), the author gets nothing", async () => {
    wp.sendNotification.mockReset();
    wp.sendNotification.mockResolvedValue({ statusCode: 201 });
    process.env.VAPID_PRIVATE_KEY = "priv";
    process.env.VAPID_SUBJECT = "mailto:admin@example.com";
    await db.insert(schema.pushSubscriptions).values([
      { userId: "b", endpoint: "https://fcm.googleapis.com/fcm/send/b", p256dh: "p", auth: "a" },
      { userId: "a", endpoint: "https://fcm.googleapis.com/fcm/send/a", p256dh: "p", auth: "a" },
    ]);
    await movieReview("a", "Great", "friends", T0);
    expect(sent()).toMatchObject([{ endpoint: "https://fcm.googleapis.com/fcm/send/b", title: "Friends’ reviews", body: "a reviewed Oppenheimer", url: "/movie/1" }]);
    // a second review an hour later: the bundle is pending again but pushed within 3 hours -> no second push yet
    wp.sendNotification.mockClear();
    await epReview("a", 2, "Nice ep", "public", hours(1));
    expect(wp.sendNotification).not.toHaveBeenCalled();
    const [row] = await bundles("b");
    expect(row.pushPendingAt).not.toBeNull();
    // a Push-off friend (c) gets the bell but never a push
    await db.insert(schema.pushSubscriptions).values({ userId: "c", endpoint: "https://fcm.googleapis.com/fcm/send/c", p256dh: "p", auth: "a" });
    await db.insert(notificationPrefs).values({ userId: "c", type: "friend_review", enabled: true, pushEnabled: false }).onConflictDoNothing();
    await movieReview("a", "Another", "friends", hours(5), 1);
    expect(sent().every((x) => x.endpoint !== "https://fcm.googleapis.com/fcm/send/c")).toBe(true);
    expect(await bundles("c")).toHaveLength(1);
  });
});
