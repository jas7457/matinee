import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ ip: "1.1.1.1", db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, ensure: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": h.ip }) }));
vi.mock("@/sync/tv-ondemand", () => ({ ensureShowBudgeted: (...a: unknown[]) => h.ensure(...a) }));

import { addDays, todayUS } from "@/lib/format";
import { getNotificationSettings } from "@/lib/notification-prefs";
import { listMuted } from "@/lib/friends";
import { WRITE_LIMITS } from "@/lib/rate-limit";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { reviewTitle } from "./account-actions";
import { muteFriendAction, setFeedFriendReviewsAction, unmuteFriendAction } from "./friend-actions";
import { loadReviewsPageAction } from "./review-actions";
import { reviewEpisodeAction, reviewSeasonAction } from "./tv-actions";
import type { SyncDb } from "@/sync/run";

const { userSettings, friendships, userBlocks, userMutes, userTitles, userEpisodeRatings, userSeasonReviews, userEpisodeWatches, notifications, writeLimits, showEpisodes, showSeasons, shows, movies } = schema;
const day = (n: number) => addDays(todayUS(), n);

describe("my reviews, friends' review bell and mutes: server actions (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    db = await makeDb("social-reviews-actions");
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    for (const t of [notifications, writeLimits, userMutes, userBlocks, friendships, userEpisodeRatings, userSeasonReviews, userEpisodeWatches, userTitles, showEpisodes, showSeasons, shows, movies, userSettings, schema.user]) await db.delete(t);
    for (const u of ["a", "b", "c", "d"]) {
      await mkUser(db, u);
      await db.insert(userSettings).values({ userId: u, handle: `h_${u}` }).onConflictDoNothing();
    }
    await db.insert(friendships).values([
      { requesterId: "a", addresseeId: "b", status: "accepted" },
      { requesterId: "c", addresseeId: "a", status: "accepted" },
    ]);
    await db.insert(movies).values({ tmdbId: 7, title: "Movie 7", sortTitle: "movie 7", isAvailable: true });
    await mkShow(db, 1, { name: "The Bear" });
    await seedSeasons(db, 1, { 1: [day(-30), day(-23)] });
    h.ensure.mockReset();
    h.ensure.mockResolvedValue("ok");
    as(null);
  });
  const review = (kind: string, text: string, visibility = "friends") =>
    kind === "movie"
      ? reviewTitle({ tmdbId: 7, mediaType: "movie", text, visibility })
      : kind === "episode"
        ? reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text, visibility })
        : reviewSeasonAction({ showId: 1, season: 1, text, visibility });

  it("signed out: nothing loads, nothing is written, mute / settings actions refuse", async () => {
    expect(await loadReviewsPageAction({ kind: "all", page: 1 })).toMatchObject({ ok: false });
    const refused = { ok: false, signedIn: false };
    expect(await muteFriendAction({ handle: "h_b" })).toMatchObject(refused);
    expect(await unmuteFriendAction({ handle: "h_b" })).toMatchObject(refused);
    expect(await setFeedFriendReviewsAction({ enabled: false })).toMatchObject(refused);
    expect(await review("movie", "x")).toMatchObject(refused);
    expect(await review("episode", "x")).toMatchObject(refused);
    expect(await review("season", "x")).toMatchObject(refused);
    for (const t of [userMutes, userTitles, userEpisodeRatings, userSeasonReviews, notifications]) expect(await db.select().from(t)).toHaveLength(0);
  });

  it("edit and delete: any kind, as the session user only (a smuggled userId is dropped; someone else's review is never reachable)", async () => {
    as("a");
    expect(await review("movie", "Mine")).toMatchObject({ ok: true });
    expect(await review("episode", "Ep mine")).toMatchObject({ ok: true });
    expect(await review("season", "Season mine")).toMatchObject({ ok: true });
    as("b");
    expect(await reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text: "B's", visibility: "public", userId: "a" })).toMatchObject({ ok: true });
    expect(await reviewTitle({ tmdbId: 7, mediaType: "movie", text: "", userId: "a" })).toMatchObject({ ok: true }); // b "deleting" a's movie review: only b's (nonexistent) row
    as("a");
    const got = await loadReviewsPageAction({ kind: "all", page: 1 });
    expect(got.ok && got.items.map((i) => [i.kind, i.review]).sort()).toEqual([["episode", "Ep mine"], ["movie", "Mine"], ["season", "Season mine"]]);
    // edit then delete
    expect(await review("movie", "Mine, edited", "public")).toMatchObject({ ok: true });
    expect(await review("episode", "")).toMatchObject({ ok: true });
    expect(await review("season", "")).toMatchObject({ ok: true });
    const after = await loadReviewsPageAction({ kind: "all", page: 1 });
    expect(after.ok && after.items.map((i) => [i.kind, i.review, i.visibility])).toEqual([["movie", "Mine, edited", "public"]]);
    expect((await db.select().from(userEpisodeRatings).where(eq(userEpisodeRatings.userId, "b"))).map((r) => r.review)).toEqual(["B's"]);
    // bad input
    for (const bad of [null, {}, { showId: 1, season: 1, episode: 1, text: "x".repeat(5001) }, { showId: 1, season: 1, episode: 1, text: "ok", visibility: "everyone" }]) expect(await reviewEpisodeAction(bad)).toMatchObject({ ok: false, signedIn: true });
    expect(await reviewTitle({ tmdbId: 7, mediaType: "movie", text: "ok", visibility: "nobody" })).toMatchObject({ ok: false });
  });

  it("saving a review tells the author's friends (bundled, once a day); private tells nobody", async () => {
    as("a");
    await review("movie", "Shared", "friends");
    await review("episode", "Also shared", "public");
    const b = await db.select().from(notifications).where(and(eq(notifications.userId, "b"), eq(notifications.type, "friend_review")));
    expect(b).toHaveLength(1);
    expect((b[0].payload as schema.FriendReviewPayload).entries).toHaveLength(2);
    expect(await db.select().from(notifications).where(eq(notifications.userId, "d"))).toHaveLength(0);
    await db.delete(notifications);
    await review("season", "Secret", "private");
    expect(await db.select().from(notifications)).toHaveLength(0);
  });

  it("the review list action: pages and filters for me; for others only what the session user may read; blocked / unknown handles are “not found”", async () => {
    as("a");
    await review("movie", "A movie", "public");
    await review("episode", "A ep", "friends");
    await review("season", "A season", "private");
    // b is a friend: friends + public; d is a stranger: public only; c (friend) with a block: nothing
    as("b");
    const seen = async (kind = "all") => {
      const r = await loadReviewsPageAction({ kind, page: 1, handle: "h_a" });
      return r.ok ? r.items.map((i) => i.kind).sort() : r.error;
    };
    expect(await seen()).toEqual(["episode", "movie"]);
    expect(await seen("season")).toEqual([]);
    as("d");
    expect(await seen()).toEqual(["movie"]);
    await db.insert(userBlocks).values({ blockerId: "a", blockedId: "d" });
    expect(await seen()).toBe("We couldn’t find that person.");
    as("b");
    expect(await loadReviewsPageAction({ kind: "all", page: 1, handle: "nobody_here" })).toEqual({ ok: false, error: "We couldn’t find that person." });
    // my own handle = everything I wrote
    as("a");
    const own = await loadReviewsPageAction({ kind: "all", page: 1, handle: "h_a" });
    expect(own.ok && own.items).toHaveLength(3);
    // strict input
    for (const bad of [null, { kind: "x", page: 1 }, { kind: "all", page: 0 }, { kind: "all", page: 51 }, { kind: "all", page: 1, handle: "a b" }, { kind: "all", page: "1" }]) {
      expect(await loadReviewsPageAction(bad === null ? undefined : bad)).toMatchObject({ ok: bad === null });
    }
    // the rows carry no user ids or emails
    const json = JSON.stringify(own.ok ? own.items : []);
    expect(json).not.toMatch(/userId|email|"a"/);
  });

  it("mute / unmute: session user only, friends only, idempotent, private (nothing about it reaches the muted person)", async () => {
    as("a");
    expect(await muteFriendAction({ handle: "h_b", userId: "c" })).toMatchObject({ ok: true, muted: true });
    expect(await muteFriendAction({ handle: "h_b" })).toMatchObject({ ok: true }); // idempotent
    expect((await db.select().from(userMutes)).map((m) => [m.userId, m.mutedUserId])).toEqual([["a", "b"]]);
    expect(await muteFriendAction({ handle: "h_d" })).toMatchObject({ ok: false, error: "You can only mute friends." });
    expect(await muteFriendAction({ handle: "h_a" })).toMatchObject({ ok: false, error: "You can’t mute yourself." });
    expect(await muteFriendAction({ handle: "nobody" })).toMatchObject({ ok: false });
    for (const bad of [null, {}, { handle: 5 }, { handle: "a b" }]) expect(await muteFriendAction(bad)).toMatchObject({ ok: false, signedIn: true });
    // b sees nothing of it: no mute rows of theirs, and cannot unmute a's mute
    as("b");
    expect(await unmuteFriendAction({ handle: "h_a" })).toMatchObject({ ok: true });
    expect(await db.select().from(userMutes)).toHaveLength(1);
    expect(await listMuted(db as never, "b")).toEqual([]);
    // a blocked person can't be muted, and disappears from the list
    as("a");
    expect((await listMuted(db as never, "a")).map((p) => p.handle)).toEqual(["h_b"]);
    await db.insert(userBlocks).values({ blockerId: "b", blockedId: "a" });
    expect(await listMuted(db as never, "a")).toEqual([]);
    expect(await muteFriendAction({ handle: "h_b" })).toMatchObject({ ok: false });
    await db.delete(userBlocks);
    expect(await unmuteFriendAction({ handle: "h_b" })).toMatchObject({ ok: true, muted: false });
    expect(await db.select().from(userMutes)).toHaveLength(0);
  });

  it("muting a friend stops their review bell for me, and clears what is already there", async () => {
    as("b"); // b reviews; a and ... b is a's friend
    await review("movie", "From b", "friends");
    expect((await db.select().from(notifications).where(eq(notifications.userId, "a"))).length).toBe(1);
    as("a");
    await muteFriendAction({ handle: "h_b" });
    expect(await db.select().from(notifications).where(eq(notifications.userId, "a"))).toHaveLength(0);
    as("b");
    await review("episode", "Again", "friends");
    expect(await db.select().from(notifications).where(eq(notifications.userId, "a"))).toHaveLength(0);
  });

  it("settings: the Friends' reviews switch is a notification type; the Activity switch is saved on its own; both listed", async () => {
    const before = await getNotificationSettings(db as never, "a");
    expect(before.feedFriendReviews).toBe(true);
    const social = before.groups.find((g) => g.id === "social")!;
    expect(social.items.find((i) => i.type === "friend_review")).toMatchObject({ label: "Friends’ reviews", enabled: true });
    as("a");
    expect(await setFeedFriendReviewsAction({ enabled: false })).toMatchObject({ ok: true, enabled: false });
    expect((await getNotificationSettings(db as never, "a")).feedFriendReviews).toBe(false);
    expect((await getNotificationSettings(db as never, "b")).feedFriendReviews).toBe(true);
    for (const bad of [null, {}, { enabled: "no" }]) expect(await setFeedFriendReviewsAction(bad)).toMatchObject({ ok: false, signedIn: true });
    // a user without a settings row gets one created, nothing else changes
    await db.delete(userSettings).where(eq(userSettings.userId, "c"));
    as("c");
    expect(await setFeedFriendReviewsAction({ enabled: false })).toMatchObject({ ok: true });
    expect((await db.select().from(userSettings).where(eq(userSettings.userId, "c")))[0]).toMatchObject({ feedFriendReviews: false, handle: null });
  });

  it("rate limits: mutes count against the write bucket", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.write; i++) await muteFriendAction({ handle: "h_b" });
    expect(await muteFriendAction({ handle: "h_b" })).toMatchObject({ ok: false, error: "Too many requests. Please wait a bit and try again." });
  });
});
