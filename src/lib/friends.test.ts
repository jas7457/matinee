import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { blockUser, cancelRequest, listBlocked, listFriends, listIncoming, listOutgoing, pendingRequestCount, removeFriend, respondToRequest, searchPeople, sendFriendRequest, SocialError, unblockUser } from "./friends";
import { listNotifications, unreadCount } from "./notifications";
import { checkRate, RateLimitError, WRITE_LIMITS } from "./rate-limit";
import { canSee, safeImage, visibleEntry, visibleTo } from "./social";
import { getActivity, getFriendsOnTitle, getProfile, getProfileCounts } from "./social-queries";
import { getVisibleReviewsForUser } from "./tv-reviews";
import { getPrivacy, saveSettings } from "./profile";
import { handleRef, peopleQuery } from "./validation";

const { movies, userTitles, user, userSettings, friendships, userBlocks, notifications, writeLimits } = schema;

describe("visibility rules (pure)", () => {
  it("self sees everything; friends see friends+public; others only public; private is owner-only", () => {
    for (const v of ["private", "friends", "public"] as const) expect(canSee(v, "self")).toBe(true);
    expect(canSee("private", "friend")).toBe(false);
    expect(canSee("friends", "friend")).toBe(true);
    expect(canSee("public", "friend")).toBe(true);
    expect(canSee("private", "none")).toBe(false);
    expect(canSee("friends", "none")).toBe(false);
    expect(canSee("public", "none")).toBe(true);
    expect(visibleTo("none")).toEqual(["public"]);
    expect(visibleTo("friend")).toEqual(["friends", "public"]);
  });
  it("visibleEntry hides what isn't allowed, and returns null when nothing is", () => {
    const row = { rating: 16, review: "great", reviewVisibility: "friends" as const };
    expect(visibleEntry(row, "private", "friend")).toEqual({ shelf: false, rating: null, review: "great" });
    expect(visibleEntry(row, "friends", "none")).toBeNull();
    expect(visibleEntry({ ...row, review: null }, "private", "friend")).toBeNull();
    expect(visibleEntry(row, "public", "none")).toEqual({ shelf: true, rating: 16, review: null });
  });
  it("only https avatars", () => {
    expect(safeImage("https://lh3.googleusercontent.com/a/x")).toBe("https://lh3.googleusercontent.com/a/x");
    expect(safeImage("javascript:alert(1)")).toBeNull();
    expect(safeImage("http://x/y.png")).toBeNull();
    expect(safeImage('https://x/y" onerror="z')).toBeNull();
  });
  it("handle and query validation", () => {
    expect(handleRef.parse(" @Ada_L ")).toBe("ada_l");
    expect(handleRef.safeParse("a b").success).toBe(false);
    expect(handleRef.safeParse("x".repeat(30)).success).toBe(false);
    expect(peopleQuery.safeParse("a").success).toBe(false);
    expect(peopleQuery.parse("  @ad ")).toBe("ad");
    expect(peopleQuery.safeParse("x".repeat(60)).success).toBe(false);
  });
});

describe("friends (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-friends-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
  });

  const NAMES: Record<string, string> = { a: "Ada Lovelace", b: "Bob Builder", c: "Cy Young", d: "Dee Dee" };
  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(friendships);
    await db.delete(userBlocks);
    await db.delete(userTitles);
    await db.delete(writeLimits);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of ["a", "b", "c", "d"]) {
      await db.insert(user).values({ id, name: NAMES[id], email: `${id}@secret.example`, image: `https://img.example/${id}.png` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    await db.insert(movies).values([1, 2, 3].map((n) => ({ tmdbId: n, title: `Movie ${n}`, sortTitle: `movie ${n}` }))).onConflictDoNothing();
  });

  const befriend = async (x: string, y: string) => {
    await sendFriendRequest(db, x, `${y}_user`);
    await respondToRequest(db, y, `${x}_user`, true);
  };
  const shelve = (userId: string, tmdbId: number, extra: Partial<typeof userTitles.$inferInsert> = {}) =>
    db.insert(userTitles).values({ userId, tmdbId, status: "watched", ...extra });

  it("request → accept makes friends, with notifications both ways", async () => {
    expect((await sendFriendRequest(db, "a", "b_user")).state).toBe("outgoing");
    expect(await pendingRequestCount(db, "b")).toBe(1);
    expect((await listIncoming(db, "b")).map((p) => p.handle)).toEqual(["a_user"]);
    expect((await listOutgoing(db, "a")).map((p) => p.handle)).toEqual(["b_user"]);
    let n = await listNotifications(db, "b");
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ type: "friend_request", actor: { handle: "a_user", name: "Ada Lovelace" } });
    expect(await unreadCount(db, "b")).toBe(1);

    expect((await respondToRequest(db, "b", "a_user", true)).state).toBe("friends");
    expect((await listFriends(db, "a")).map((p) => p.handle)).toEqual(["b_user"]);
    expect((await listFriends(db, "b")).map((p) => p.handle)).toEqual(["a_user"]);
    n = await listNotifications(db, "a");
    expect(n[0]).toMatchObject({ type: "friend_accepted", actor: { handle: "b_user" } });
    expect((await listNotifications(db, "b"))[0].read).toBe(true); // the request is read once answered
    expect(await pendingRequestCount(db, "b")).toBe(0);
  });

  it("cannot friend yourself (and the database refuses too)", async () => {
    await expect(sendFriendRequest(db, "a", "a_user")).rejects.toThrow(SocialError);
    await expect(db.insert(friendships).values({ requesterId: "a", addresseeId: "a" })).rejects.toThrow();
    expect(await db.select().from(friendships)).toHaveLength(0);
  });

  it("duplicate requests are idempotent: one row, one notification", async () => {
    await sendFriendRequest(db, "a", "b_user");
    await sendFriendRequest(db, "a", "b_user");
    await sendFriendRequest(db, "a", "b_user");
    expect(await db.select().from(friendships)).toHaveLength(1);
    expect(await db.select().from(notifications)).toHaveLength(1);
    // the unique index is on the PAIR: a second row the other way round is refused
    await expect(db.insert(friendships).values({ requesterId: "b", addresseeId: "a" })).rejects.toThrow();
    // asking someone who already asked you accepts their request
    expect((await sendFriendRequest(db, "b", "a_user")).state).toBe("friends");
    expect(await db.select().from(friendships)).toHaveLength(1);
    expect((await sendFriendRequest(db, "a", "b_user")).state).toBe("friends");
  });

  it("cannot accept a request addressed to someone else, nor your own, nor one that doesn't exist", async () => {
    await sendFriendRequest(db, "a", "b_user");
    await expect(respondToRequest(db, "c", "a_user", true)).rejects.toThrow(SocialError); // c isn't the addressee
    await expect(respondToRequest(db, "a", "b_user", true)).rejects.toThrow(SocialError); // a is the requester
    await expect(respondToRequest(db, "c", "nobody_x", true)).rejects.toThrow(SocialError);
    expect((await db.select().from(friendships))[0].status).toBe("pending");
    expect(await listFriends(db, "a")).toHaveLength(0);
  });

  it("decline: the sender can't re-send and isn't told; the decliner can ask them instead", async () => {
    await sendFriendRequest(db, "a", "b_user");
    await respondToRequest(db, "b", "a_user", false);
    expect(await listIncoming(db, "b")).toHaveLength(0);
    expect((await listOutgoing(db, "a")).map((p) => p.handle)).toEqual(["b_user"]); // still looks pending
    expect((await sendFriendRequest(db, "a", "b_user")).state).toBe("outgoing");
    expect(await db.select().from(notifications).where(eq(notifications.userId, "b"))).toHaveLength(1); // no second ping
    expect((await sendFriendRequest(db, "b", "a_user")).state).toBe("outgoing"); // b asks a now
    expect((await listIncoming(db, "a")).map((p) => p.handle)).toEqual(["b_user"]);
    await respondToRequest(db, "a", "b_user", true);
    expect(await listFriends(db, "a")).toHaveLength(1);
  });

  it("cancel deletes my request and its notification; remove ends a friendship; both idempotent", async () => {
    await sendFriendRequest(db, "a", "b_user");
    await cancelRequest(db, "a", "b_user");
    await cancelRequest(db, "a", "b_user");
    expect(await db.select().from(friendships)).toHaveLength(0);
    expect(await db.select().from(notifications)).toHaveLength(0);
    // only the requester can cancel
    await sendFriendRequest(db, "a", "b_user");
    await cancelRequest(db, "b", "a_user");
    expect(await db.select().from(friendships)).toHaveLength(1);
    await respondToRequest(db, "b", "a_user", true);
    await cancelRequest(db, "a", "b_user"); // doesn't touch accepted friendships
    expect(await listFriends(db, "a")).toHaveLength(1);
    await removeFriend(db, "b", "a_user");
    await removeFriend(db, "b", "a_user");
    expect(await listFriends(db, "a")).toHaveLength(0);
  });

  it("blocking: friendship and requests vanish, nobody can find, ask or open the other, unblock restores nothing", async () => {
    await befriend("a", "b");
    await blockUser(db, "a", "b_user");
    await blockUser(db, "a", "b_user"); // idempotent
    expect(await listFriends(db, "a")).toHaveLength(0);
    expect(await db.select().from(friendships)).toHaveLength(0);
    expect(await getProfile(db, "a", "b_user")).toBeNull();
    expect(await getProfile(db, "b", "a_user")).toBeNull(); // both directions are a 404
    expect(await searchPeople(db, "b", "ada")).toEqual([]);
    expect(await searchPeople(db, "a", "bob")).toEqual([]);
    await expect(sendFriendRequest(db, "b", "a_user")).rejects.toThrow(SocialError);
    await expect(sendFriendRequest(db, "a", "b_user")).rejects.toThrow(SocialError);
    expect((await listBlocked(db, "a")).map((p) => p.handle)).toEqual(["b_user"]);
    expect(await listBlocked(db, "b")).toEqual([]);
    await unblockUser(db, "a", "b_user");
    expect(await listBlocked(db, "a")).toEqual([]);
    expect(await getProfile(db, "b", "a_user")).not.toBeNull();
    expect(await listFriends(db, "a")).toHaveLength(0);
    await expect(blockUser(db, "a", "a_user")).rejects.toThrow(SocialError);
  });

  it("search: prefix on handle / name / any word, case-insensitive, min 2 chars, ≤ 20, no emails or ids, wildcards are literal", async () => {
    const r = await searchPeople(db, "a", "BO");
    expect(r.map((p) => p.handle)).toEqual(["b_user"]);
    expect(Object.keys(r[0]).sort()).toEqual(["handle", "image", "name", "state"]);
    expect(JSON.stringify(r)).not.toContain("secret.example");
    expect((await searchPeople(db, "a", "builder")).map((p) => p.handle)).toEqual(["b_user"]); // word prefix
    expect((await searchPeople(db, "a", "@c_u")).map((p) => p.handle)).toEqual(["c_user"]);
    expect(await searchPeople(db, "a", "uil")).toEqual([]); // not a mid-word match
    expect(await searchPeople(db, "b", "ada")).toHaveLength(1);
    expect(await searchPeople(db, "a", "ada")).toEqual([]); // not yourself
    await expect(searchPeople(db, "a", "b")).rejects.toThrow();
    expect(await searchPeople(db, "a", "%%")).toEqual([]);
    expect(await searchPeople(db, "a", "__")).toEqual([]);
    for (let i = 0; i < 30; i++) {
      await db.insert(user).values({ id: `u${i}`, name: `Zed ${i}`, email: `u${i}@x.example` });
      await db.insert(userSettings).values({ userId: `u${i}`, handle: `zed_${String(i).padStart(2, "0")}` });
    }
    expect(await searchPeople(db, "a", "zed")).toHaveLength(20);
    await sendFriendRequest(db, "a", "zed_01");
    expect((await searchPeople(db, "a", "zed_01"))[0].state).toBe("outgoing");
  });

  it("friend requests are rate limited to 20 per hour per user; search to 30 a minute", async () => {
    const now = new Date("2026-05-01T12:10:00Z");
    for (let i = 0; i < WRITE_LIMITS.friendRequest; i++) await checkRate(db, "a", "friendRequest", now);
    await expect(checkRate(db, "a", "friendRequest", new Date("2026-05-01T12:50:00Z"))).rejects.toBeInstanceOf(RateLimitError);
    await checkRate(db, "b", "friendRequest", now);
    await checkRate(db, "a", "friendRequest", new Date("2026-05-01T13:00:00Z")); // next hour
    for (let i = 0; i < WRITE_LIMITS.search; i++) await checkRate(db, "a", "search", now);
    await expect(checkRate(db, "a", "search", now)).rejects.toBeInstanceOf(RateLimitError);
  });

  const reviewsOf = async (viewer: string, author: string) => (await getVisibleReviewsForUser(db, viewer, author)).items;
  describe("profiles, movie section and feed", () => {
    beforeEach(async () => {
      // b: friends with a. c: stranger. b's shelves are friends-only; one review each visibility.
      await befriend("a", "b");
      await shelve("b", 1, { rating: 18, ratedAt: new Date(), review: "friends-review", reviewVisibility: "friends", reviewCreatedAt: new Date(), reviewUpdatedAt: new Date() });
      await shelve("b", 2, { status: "want_to_watch", review: "public-review", reviewVisibility: "public", reviewCreatedAt: new Date(), reviewUpdatedAt: new Date() });
      await shelve("b", 3, { review: "private-review", reviewVisibility: "private", reviewCreatedAt: new Date(), reviewUpdatedAt: new Date() });
    });

    it("a non-friend sees only public items; friends see friends+public; the owner sees all; private is owner-only", async () => {
      const asStranger = (await getProfile(db, "c", "b_user"))!;
      expect(asStranger).toMatchObject({ relation: "none", shelvesVisible: false });
      expect((await reviewsOf("c", "b")).map((r) => r.review)).toEqual(["public-review"]);
      expect(await getProfileCounts(db, "c", asStranger)).toMatchObject({ shelves: { watched: 0, want_to_watch: 0 }, ratings: 0, reviews: 1 });

      const asFriend = (await getProfile(db, "a", "b_user"))!;
      expect(asFriend).toMatchObject({ relation: "friends", shelvesVisible: true });
      expect((await reviewsOf("a", "b")).map((r) => r.review).sort()).toEqual(["friends-review", "public-review"]);
      expect(await getProfileCounts(db, "a", asFriend)).toMatchObject({ shelves: { watched: 2, want_to_watch: 1 }, ratings: 1, reviews: 2 });

      const own = (await getProfile(db, "b", "b_user"))!;
      expect(own.relation).toBe("self");
      expect((await reviewsOf("b", "b")).map((r) => r.review).sort()).toEqual(["friends-review", "private-review", "public-review"]);
    });

    it("shelves visibility: 'private' hides shelves and ratings from friends (reviews keep their own setting); 'public' opens them to everyone", async () => {
      await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "b"));
      const f = (await getProfile(db, "a", "b_user"))!;
      expect(f.shelvesVisible).toBe(false);
      expect((await reviewsOf("a", "b")).every((r) => r.rating === null)).toBe(true);
      expect((await getProfile(db, "b", "b_user"))!.shelvesVisible).toBe(true);
      await db.update(userSettings).set({ shelvesVisibility: "public" }).where(eq(userSettings.userId, "b"));
      expect((await getProfile(db, "c", "b_user"))!.shelvesVisible).toBe(true);
    });

    it("movie page: friends' status, rating and review respect visibility; the average needs ≥ 2 visible ratings", async () => {
      let r = await getFriendsOnTitle(db, "a", 1);
      expect(r.entries).toHaveLength(1);
      expect(r.entries[0]).toMatchObject({ handle: "b_user", status: "watched", rating: 18, review: "friends-review" });
      expect(r.average).toBeNull();
      await befriend("a", "c");
      await shelve("c", 1, { rating: 10 });
      r = await getFriendsOnTitle(db, "a", 1);
      expect(r.average).toEqual({ stars: 3.5, count: 2 }); // (4.5 + 2.5) / 2
      // c hides shelves → c's rating leaves the average and the list
      await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "c"));
      r = await getFriendsOnTitle(db, "a", 1);
      expect(r.entries.map((e) => e.handle)).toEqual(["b_user"]);
      expect(r.average).toBeNull();
      // b: shelves private but friends-review: the review still shows, status and rating don't
      await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "b"));
      r = await getFriendsOnTitle(db, "a", 1);
      expect(r.entries[0]).toMatchObject({ status: null, rating: null, review: "friends-review" });
      // a private review is never shown
      expect((await getFriendsOnTitle(db, "a", 3)).entries).toEqual([]);
      // a stranger has no friends
      expect((await getFriendsOnTitle(db, "d", 1)).entries).toEqual([]);
    });

    it("activity feed: friends only, last 30 days, visibility respected, newest first, paginated", async () => {
      await befriend("a", "c");
      const old = new Date(Date.now() - 40 * 86_400_000);
      await shelve("c", 1, { statusChangedAt: old, ratedAt: old, rating: 8 });
      let feed = await getActivity(db, "a");
      expect(feed.items.map((i) => `${i.who.handle}:${i.tmdbId}`).sort()).toEqual(["b_user:1", "b_user:2", "b_user:3"]);
      // b's private review on 3 isn't shown but the shelf move is
      const three = feed.items.find((i) => i.tmdbId === 3)!;
      expect(three).toMatchObject({ kind: "shelf", review: null, status: "watched" });
      expect(feed.items.find((i) => i.tmdbId === 1)).toMatchObject({ kind: "review", review: "friends-review", rating: 18 });
      expect(feed.items.some((i) => i.who.handle === "c_user")).toBe(false); // too old
      // d (no friends) sees nothing; c (friend of a, not of b) doesn't see b's activity
      expect((await getActivity(db, "d")).items).toEqual([]);
      expect((await getActivity(db, "c")).items.some((i) => i.who.handle === "b_user")).toBe(false);
      // shelves private → only reviews remain, as review events without status
      await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "b"));
      feed = await getActivity(db, "a");
      expect(feed.items.map((i) => i.tmdbId).sort()).toEqual([1, 2]);
      expect(feed.items.every((i) => i.status === null && i.rating === null && i.kind === "review")).toBe(true);
      // pagination
      await db.update(userSettings).set({ shelvesVisibility: "friends" }).where(eq(userSettings.userId, "b"));
      for (let n = 10; n < 35; n++) {
        await db.insert(movies).values({ tmdbId: n, title: `M${n}`, sortTitle: `m${n}` }).onConflictDoNothing();
        await shelve("b", n);
      }
      const p1 = await getActivity(db, "a", 1);
      const p2 = await getActivity(db, "a", 2);
      expect(p1.items).toHaveLength(20);
      expect(p1.hasMore).toBe(true);
      expect(p2.items.length).toBe(8);
      expect(p2.hasMore).toBe(false);
      expect(new Set([...p1.items, ...p2.items].map((i) => i.tmdbId)).size).toBe(28);
    });
  });

  it("settings: visibility controls validate and save", async () => {
    expect(await getPrivacy(db, "a")).toEqual({ shelvesVisibility: "friends", friendsVisibility: "friends", defaultReviewVisibility: "friends" });
    const base = { services: [], languages: ["en"], minCritics: 0, minAudience: 0, minVotes: 0 };
    expect(await saveSettings(db, "a", { ...base, shelvesVisibility: "private", defaultReviewVisibility: "public" })).toEqual({ ok: true });
    expect(await getPrivacy(db, "a")).toEqual({ shelvesVisibility: "private", friendsVisibility: "friends", defaultReviewVisibility: "public" });
    expect((await saveSettings(db, "a", { ...base, shelvesVisibility: "everyone" })).ok).toBe(false);
    expect(await saveSettings(db, "a", base)).toEqual({ ok: true }); // omitted = unchanged
    expect((await getPrivacy(db, "a")).shelvesVisibility).toBe("private");
  });

  it("deleting a user deletes their friendships, blocks and friend notifications", async () => {
    await befriend("a", "b");
    await blockUser(db, "c", "a_user");
    await db.delete(user).where(eq(user.id, "a"));
    expect(await db.select().from(friendships)).toHaveLength(0);
    expect(await db.select().from(userBlocks)).toHaveLength(0);
    // b's "friend accepted" notification from a is hidden since a is gone
    expect(await listNotifications(db, "b")).toEqual([]);
  });

  it("XSS payloads in names and reviews are rendered as text", async () => {
    const payload = `<script>alert(1)</script><img src=x onerror=alert(1)>`;
    await db.update(user).set({ name: payload }).where(eq(user.id, "b"));
    await shelve("b", 1, { review: payload, reviewVisibility: "public", reviewUpdatedAt: new Date(), reviewCreatedAt: new Date() });
    await befriend("a", "b");
    const profile = (await getProfile(db, "a", "b_user"))!;
    const reviews = await reviewsOf("a", "b");
    const feed = await getActivity(db, "a");
    const fr = await getFriendsOnTitle(db, "a", 1);
    const html = renderToStaticMarkup(
      createElement("div", null, createElement("h1", null, profile.name), createElement("p", null, reviews[0].review), createElement("i", null, feed.items[0].who.name, feed.items[0].review), createElement("b", null, fr.entries[0].name, fr.entries[0].review)),
    );
    expect(html).not.toMatch(/<script|<img/i);
    expect(html).toContain("&lt;script&gt;");
    expect((await searchPeople(db, "a", "<script")).map((p) => p.name)).toEqual([payload]); // returned as data; rendering escapes it
  });
});
