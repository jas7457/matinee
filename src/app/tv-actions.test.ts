import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ ip: "1.1.1.1", db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, ensure: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": h.ip }) }));
vi.mock("@/sync/tv-ondemand", () => ({ ensureShowBudgeted: (...a: unknown[]) => h.ensure(...a) }));

import { addDays, todayUS } from "@/lib/format";
import { WRITE_LIMITS } from "@/lib/rate-limit";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { clearShowProgressAction, loadReviewsAction, loadSeasonAction, markEpisodeAction, markSeasonAction, rateEpisodeAction, rateSeasonAction, reviewEpisodeAction, reviewSeasonAction, setGlobalPushAction, setNotificationPrefAction, setPushPrefAction, setTitleNotifyAction } from "./tv-actions";
import { getNotificationSettings } from "@/lib/notification-prefs";
import type { SyncDb } from "@/sync/run";

const { userEpisodeRatings, userSeasonReviews, userSettings, friendships, userEpisodeWatches, userSeasonRatings, userTitles, titleNotify, notificationPrefs, writeLimits, showEpisodes, showSeasons, shows } = schema;
const day = (n: number) => addDays(todayUS(), n);

describe("TV server actions (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    db = await makeDb("tv-actions");
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    for (const t of [writeLimits, userEpisodeRatings, userSeasonReviews, friendships, userSettings, userEpisodeWatches, userSeasonRatings, titleNotify, notificationPrefs, userTitles, showEpisodes, showSeasons, shows, schema.user]) await db.delete(t);
    await mkUser(db, "a");
    await mkUser(db, "b");
    await mkShow(db, 1);
    await seedSeasons(db, 1, { 1: [day(-30), day(-23), day(-16)], 2: [day(-9), day(5)] });
    h.ensure.mockReset();
    h.ensure.mockResolvedValue("ok");
    as(null);
  });

  it("signed out: every action refuses (signedIn: false) and changes nothing", async () => {
    const refused = { ok: false, signedIn: false };
    expect(await markEpisodeAction({ showId: 1, season: 1, episode: 1, watched: true })).toMatchObject(refused);
    expect(await markSeasonAction({ showId: 1, season: 1, watched: true })).toMatchObject(refused);
    expect(await rateSeasonAction({ showId: 1, season: 1, rating: 10 })).toMatchObject(refused);
    expect(await setTitleNotifyAction({ mediaType: "tv", tmdbId: 1, mode: "off" })).toMatchObject(refused);
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: false })).toMatchObject(refused);
    expect(await setPushPrefAction({ type: "tv_new_episodes", enabled: false })).toMatchObject(refused);
    expect(await setGlobalPushAction({ enabled: false })).toMatchObject(refused);
    for (const t of [userEpisodeWatches, userSeasonRatings, titleNotify, notificationPrefs, userTitles, writeLimits]) expect(await db.select().from(t)).toHaveLength(0);
    expect(h.ensure).not.toHaveBeenCalled();
  });

  it("the user comes from the session: a smuggled userId is ignored; the result carries the progress", async () => {
    as("a");
    const r = await markEpisodeAction({ showId: 1, season: 1, episode: 2, watched: true, includeEarlier: true, userId: "b" });
    expect(r).toMatchObject({ ok: true, changed: 2, shelf: "watching", shelfChanged: true });
    const p = (r as { progress: { watched: number; upNext: { episode: number } | null } }).progress;
    expect(p).toMatchObject({ watched: 2, upNext: { season: 1, episode: 3 } });
    expect((await db.select().from(userEpisodeWatches)).map((w) => w.userId)).toEqual(["a", "a"]);
    expect(await db.select().from(userTitles).where(eq(userTitles.userId, "b"))).toHaveLength(0);
  });

  it("authorization: unmarking and season actions only ever touch the signed-in user's rows", async () => {
    as("a");
    await markSeasonAction({ showId: 1, season: 1, watched: true });
    as("b");
    expect(await markEpisodeAction({ showId: 1, season: 1, episode: 1, watched: false })).toMatchObject({ ok: true, changed: 0 });
    expect(await markSeasonAction({ showId: 1, season: 1, watched: false, userId: "a" })).toMatchObject({ ok: true, changed: 0 });
    expect(await db.select().from(userEpisodeWatches).where(eq(userEpisodeWatches.userId, "a"))).toHaveLength(3);
    await rateSeasonAction({ showId: 1, season: 1, rating: 12 });
    as("a");
    await rateSeasonAction({ showId: 1, season: 1, rating: 16 });
    await rateSeasonAction({ showId: 1, season: 1, rating: null });
    expect((await db.select().from(userSeasonRatings)).map((r) => [r.userId, r.rating])).toEqual([["b", 12]]);
    await setTitleNotifyAction({ mediaType: "tv", tmdbId: 1, mode: "all", userId: "b" });
    expect((await db.select().from(titleNotify)).map((r) => [r.userId, r.mode])).toEqual([["a", "all"]]);
  });

  it("bad input is a clean error, nothing is stored", async () => {
    as("a");
    for (const bad of [null, {}, { showId: "1", season: 1, episode: 1, watched: true }, { showId: 1, season: -1, episode: 1, watched: true }, { showId: 0, season: 1, episode: 1, watched: true }, { showId: 1, season: 1, episode: 1, watched: "yes" }]) {
      expect(await markEpisodeAction(bad)).toMatchObject({ ok: false, signedIn: true });
    }
    expect(await markEpisodeAction({ showId: 1, season: 2, episode: 2, watched: true })).toMatchObject({ ok: false, error: expect.stringMatching(/hasn’t aired/) });
    expect(await rateSeasonAction({ showId: 1, season: 1, rating: 21 })).toMatchObject({ ok: false });
    expect(await rateSeasonAction({ showId: 1, season: 1, rating: 0.5 })).toMatchObject({ ok: false });
    expect(await setTitleNotifyAction({ mediaType: "movie", tmdbId: 1, mode: "all" })).toMatchObject({ ok: false });
    expect(await setTitleNotifyAction({ mediaType: "tv", tmdbId: 1, mode: "sometimes" })).toMatchObject({ ok: false });
    expect(await setTitleNotifyAction({ mediaType: "tv", tmdbId: 999, mode: "all" })).toMatchObject({ ok: false, error: expect.stringMatching(/find that show/) });
    expect(await setNotificationPrefAction({ type: "friend_requestz", enabled: true })).toMatchObject({ ok: false });
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: "no" })).toMatchObject({ ok: false });
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(0);
    expect(await db.select().from(userSeasonRatings)).toHaveLength(0);
    expect(await db.select().from(titleNotify)).toHaveLength(0);
    expect(await db.select().from(notificationPrefs)).toHaveLength(0);
  });

  it("an unknown show (TMDB doesn't know it) or an exhausted on-demand budget is refused politely", async () => {
    as("a");
    h.ensure.mockResolvedValueOnce("missing");
    expect(await markEpisodeAction({ showId: 77, season: 1, episode: 1, watched: true })).toMatchObject({ ok: false, error: expect.stringMatching(/find that show/) });
    h.ensure.mockResolvedValueOnce("budget");
    expect(await markSeasonAction({ showId: 77, season: 1, watched: true })).toMatchObject({ ok: false, error: expect.stringMatching(/later/) });
  });

  it("notification settings: toggles are stored per user, any type, and a title mode can be reset", async () => {
    as("a");
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: false })).toMatchObject({ ok: true, enabled: false });
    expect(await setNotificationPrefAction({ type: "now_streaming", enabled: false })).toMatchObject({ ok: true });
    await setNotificationPrefAction({ type: "now_streaming", enabled: true });
    await setTitleNotifyAction({ mediaType: "tv", tmdbId: 1, mode: "seasons" });
    const s = await getNotificationSettings(db, "a");
    const on = Object.fromEntries(s.groups.flatMap((g) => g.items.map((i) => [i.type, i.enabled])));
    expect(on).toMatchObject({ tv_new_episodes: false, now_streaming: true, tv_season_announced: true, friend_request: true });
    expect(s.groups.map((g) => g.id)).toEqual(["tv", "movies", "social"]);
    expect(s.titles).toEqual([{ tmdbId: 1, name: "Show 1", mode: "seasons" }]);
    expect(await setTitleNotifyAction({ mediaType: "tv", tmdbId: 1, mode: null })).toMatchObject({ ok: true, mode: null });
    expect((await getNotificationSettings(db, "a")).titles).toEqual([]);
    expect((await getNotificationSettings(db, "b")).groups[0].items.every((i) => i.enabled)).toBe(true);
  });

  it("Push settings: per type and global, session user only; Push can't be switched on while In-app is off; bad input is refused", async () => {
    as("a");
    expect(await setPushPrefAction({ type: "friend_request", enabled: false, userId: "b" })).toMatchObject({ ok: true, enabled: false });
    expect(await setGlobalPushAction({ enabled: false, userId: "b" })).toMatchObject({ ok: true, enabled: false });
    let s = await getNotificationSettings(db, "a");
    expect(s.pushEnabled).toBe(false);
    expect(s.groups.flatMap((g) => g.items).find((i) => i.type === "friend_request")).toMatchObject({ enabled: true, push: false });
    const b = await getNotificationSettings(db, "b");
    expect(b.pushEnabled).toBe(true);
    expect(b.groups.flatMap((g) => g.items).every((i) => i.enabled && i.push)).toBe(true);
    await setNotificationPrefAction({ type: "now_streaming", enabled: false });
    expect(await setPushPrefAction({ type: "now_streaming", enabled: true })).toMatchObject({ ok: false, error: expect.stringMatching(/in-app/i) });
    expect(await setPushPrefAction({ type: "nope", enabled: true })).toMatchObject({ ok: false });
    expect(await setPushPrefAction({ type: "friend_request", enabled: "yes" })).toMatchObject({ ok: false });
    expect(await setGlobalPushAction({ enabled: 1 })).toMatchObject({ ok: false });
    s = await getNotificationSettings(db, "a");
    expect(s.groups.flatMap((g) => g.items).find((i) => i.type === "now_streaming")).toMatchObject({ enabled: false, push: true });
  });

  it("clearing progress: signed out refused; only the session user's rows of that show go (a smuggled userId is ignored); bad input is a clean error", async () => {
    expect(await clearShowProgressAction({ showId: 1 })).toMatchObject({ ok: false, signedIn: false });
    as("a");
    await markSeasonAction({ showId: 1, season: 1, watched: true });
    await rateSeasonAction({ showId: 1, season: 1, rating: 12 });
    as("b");
    await markSeasonAction({ showId: 1, season: 1, watched: true });
    await rateSeasonAction({ showId: 1, season: 1, rating: 16 });
    expect(await clearShowProgressAction({ showId: 1, userId: "a" })).toMatchObject({ ok: true, watches: 3, ratings: 1 });
    expect((await db.select().from(userEpisodeWatches)).map((w) => w.userId)).toEqual(["a", "a", "a"]);
    expect((await db.select().from(userSeasonRatings)).map((r) => [r.userId, r.rating])).toEqual([["a", 12]]);
    for (const bad of [null, {}, { showId: "1" }, { showId: 0 }]) expect(await clearShowProgressAction(bad)).toMatchObject({ ok: false, signedIn: true });
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(3);
  });

  it("the remove flow: removing a show keeps the episode progress, “also clear” deletes it (shelf row, rating and review go with the removal)", async () => {
    as("a");
    await markEpisodeAction({ showId: 1, season: 1, episode: 2, watched: true, includeEarlier: true });
    await rateSeasonAction({ showId: 1, season: 1, rating: 12 });
    await db.delete(userTitles).where(and(eq(userTitles.userId, "a"), eq(userTitles.tmdbId, 1))); // what removing a show does to its shelf row (removeTitle)
    expect(await db.select().from(userTitles)).toHaveLength(0);
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(2); // "Remove, keep progress"
    expect(await clearShowProgressAction({ showId: 1 })).toMatchObject({ ok: true, watches: 2, ratings: 1 }); // "Remove and clear progress"
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(0);
    // Re-adding a kept show brings the progress back: marking again puts it on Watching with the same watches.
  });

  it("loading a season is public: signed out sees the episodes with nothing watched; signed in sees their own check-offs only", async () => {
    as("a");
    await markEpisodeAction({ showId: 1, season: 1, episode: 2, watched: true });
    as(null);
    h.ensure.mockClear();
    const out = await loadSeasonAction({ showId: 1, season: 1 });
    expect(out).toMatchObject({ ok: true });
    expect((out as { episodes: { episode: number; watched: boolean }[] }).episodes.map((e) => [e.episode, e.watched])).toEqual([[1, false], [2, false], [3, false]]);
    as("a");
    expect(((await loadSeasonAction({ showId: 1, season: 1 })) as { episodes: { watched: boolean }[] }).episodes.map((e) => e.watched)).toEqual([false, true, false]);
    as("b");
    expect(((await loadSeasonAction({ showId: 1, season: 1, userId: "a" })) as { episodes: { watched: boolean }[] }).episodes.some((e) => e.watched)).toBe(false);
    // Unknown season / show: an empty list, never TMDB (the ensure mock is never called by reads).
    expect(await loadSeasonAction({ showId: 1, season: 9 })).toMatchObject({ ok: true, episodes: [] });
    expect(await loadSeasonAction({ showId: 999, season: 1 })).toMatchObject({ ok: true, episodes: [] });
    for (const bad of [null, {}, { showId: 1 }, { showId: "1", season: 1 }, { showId: 1, season: -1 }, { showId: 0, season: 1 }]) expect(await loadSeasonAction(bad)).toMatchObject({ ok: false });
    expect(h.ensure.mock.calls.length).toBe(0);
  });

  it("season reads are limited per IP", async () => {
    h.ip = "9.9.9.9";
    let blocked = false;
    for (let i = 0; i < 130 && !blocked; i++) blocked = !(await loadSeasonAction({ showId: 1, season: 1 })).ok;
    expect(blocked).toBe(true);
    h.ip = "8.8.8.8";
    expect(await loadSeasonAction({ showId: 1, season: 1 })).toMatchObject({ ok: true });
    h.ip = "1.1.1.1";
  });

  it("rate limited per user (tv bucket, 120/min)", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.tv; i++) await setNotificationPrefAction({ type: "tv_new_episodes", enabled: i % 2 === 0 });
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: true })).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/Too many/) });
    as("b");
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: true })).toMatchObject({ ok: true });
    const [w] = await db.select().from(writeLimits).where(and(eq(writeLimits.userId, "a"), eq(writeLimits.bucket, "tv")));
    expect(w.count).toBeGreaterThan(WRITE_LIMITS.tv);
  });
  it("episode / season ratings and reviews: signed out refused; the session user only; rating marks watched and returns the progress", async () => {
    const refused = { ok: false, signedIn: false };
    expect(await rateEpisodeAction({ showId: 1, season: 1, episode: 1, rating: 8 })).toMatchObject(refused);
    expect(await reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text: "x" })).toMatchObject(refused);
    expect(await reviewSeasonAction({ showId: 1, season: 1, text: "x" })).toMatchObject(refused);
    for (const t of [userEpisodeRatings, userSeasonReviews, userEpisodeWatches, userTitles, writeLimits]) expect(await db.select().from(t)).toHaveLength(0);
    as("a");
    const r = await rateEpisodeAction({ showId: 1, season: 1, episode: 2, rating: 16, userId: "b" });
    expect(r).toMatchObject({ ok: true, rating: 16, changed: 1, shelf: "watching", shelfChanged: true, progress: { watched: 1 } });
    expect((await db.select().from(userEpisodeRatings)).map((x) => [x.userId, x.episodeNumber, x.rating])).toEqual([["a", 2, 16]]);
    expect(await reviewEpisodeAction({ showId: 1, season: 1, episode: 3, text: "Nice", visibility: "public", userId: "b" })).toMatchObject({ ok: true, review: "Nice", visibility: "public" });
    expect(await reviewSeasonAction({ showId: 1, season: 1, text: "Season", userId: "b" })).toMatchObject({ ok: true, review: "Season", visibility: "friends" });
    expect((await db.select().from(userSeasonReviews)).map((x) => x.userId)).toEqual(["a"]);
    expect(await db.select().from(userEpisodeRatings).where(eq(userEpisodeRatings.userId, "b"))).toHaveLength(0);
  });

  it("bad input is a clean error; unaired episodes are refused; nothing is stored", async () => {
    as("a");
    for (const bad of [null, {}, { showId: 1, season: 1, episode: 1, rating: 0 }, { showId: 1, season: 1, episode: 1, rating: 21 }, { showId: 1, season: 1, episode: 1, rating: 1.5 }]) expect(await rateEpisodeAction(bad)).toMatchObject({ ok: false, signedIn: true });
    for (const bad of [{ showId: 1, season: 1, episode: 1, text: "x", visibility: "world" }, { showId: 1, season: 1, episode: 1, text: "x".repeat(5001) }, { showId: 1, season: 1, episode: 1, text: 7 }]) expect(await reviewEpisodeAction(bad)).toMatchObject({ ok: false, signedIn: true });
    expect(await reviewSeasonAction({ showId: 1, season: 0, text: "x" })).toMatchObject({ ok: false });
    expect(await rateEpisodeAction({ showId: 1, season: 2, episode: 2, rating: 8 })).toMatchObject({ ok: false, error: expect.stringMatching(/hasn’t aired/) });
    expect(await reviewSeasonAction({ showId: 1, season: 3, text: "x" })).toMatchObject({ ok: false, error: expect.stringMatching(/hasn’t aired/) });
    expect(await db.select().from(userEpisodeRatings)).toHaveLength(0);
    expect(await db.select().from(userSeasonReviews)).toHaveLength(0);
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(0);
  });

  it("text reviews also count against the tighter review bucket (10 a minute)", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.review; i++) expect(await reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text: `take ${i}` })).toMatchObject({ ok: true });
    expect(await reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text: "one too many" })).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/Too many requests/) });
    expect(await reviewSeasonAction({ showId: 1, season: 1, text: "also too many" })).toMatchObject({ ok: false, error: expect.stringMatching(/Too many requests/) });
    // Ratings only use the general `tv` bucket.
    expect(await rateEpisodeAction({ showId: 1, season: 1, episode: 1, rating: 12 })).toMatchObject({ ok: true });
  });

  it("loadReviewsAction: signed out gets nothing; signed in gets what that person may read (friends' + public, never private)", async () => {
    await mkUser(db, "c");
    for (const u of ["a", "b", "c"]) await db.insert(userSettings).values({ userId: u, handle: `h_${u}`, services: [] });
    await db.insert(friendships).values({ requesterId: "a", addresseeId: "b", status: "accepted" });
    as("b");
    await reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text: "b friends", visibility: "friends" });
    as("c");
    await reviewEpisodeAction({ showId: 1, season: 1, episode: 1, text: "c public", visibility: "public" });
    await reviewSeasonAction({ showId: 1, season: 1, text: "c season", visibility: "private" });
    as(null);
    expect(await loadReviewsAction({ showId: 1, season: 1, episode: 1 })).toEqual({ ok: true, cards: [] });
    as("a");
    const r = await loadReviewsAction({ showId: 1, season: 1, episode: 1 });
    expect(r.ok && r.cards.map((c) => c.review)).toEqual(["b friends", "c public"]);
    const s = await loadReviewsAction({ showId: 1, season: 1 });
    expect(s.ok && s.cards).toEqual([]);
    expect(await loadReviewsAction({ showId: 0, season: 1 })).toMatchObject({ ok: false });
    expect(await loadReviewsAction({ showId: 1, season: 1, episode: "1" })).toMatchObject({ ok: false });
  });

});
