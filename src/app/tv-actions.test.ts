import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, ensure: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("@/sync/tv-ondemand", () => ({ ensureShowBudgeted: (...a: unknown[]) => h.ensure(...a) }));

import { addDays, todayUS } from "@/lib/format";
import { WRITE_LIMITS } from "@/lib/rate-limit";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { markEpisodeAction, markSeasonAction, rateSeasonAction, setNotificationPrefAction, setTitleNotifyAction } from "./tv-actions";
import { getNotificationSettings } from "@/lib/notification-prefs";
import type { SyncDb } from "@/sync/run";

const { userEpisodeWatches, userSeasonRatings, userTitles, titleNotify, notificationPrefs, writeLimits, showEpisodes, showSeasons, shows } = schema;
const day = (n: number) => addDays(todayUS(), n);

describe("TV server actions (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    db = await makeDb("tv-actions");
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    for (const t of [writeLimits, userEpisodeWatches, userSeasonRatings, titleNotify, notificationPrefs, userTitles, showEpisodes, showSeasons, shows, schema.user]) await db.delete(t);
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

  it("rate limited per user (tv bucket, 120/min)", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.tv; i++) await setNotificationPrefAction({ type: "tv_new_episodes", enabled: i % 2 === 0 });
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: true })).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/Too many/) });
    as("b");
    expect(await setNotificationPrefAction({ type: "tv_new_episodes", enabled: true })).toMatchObject({ ok: true });
    const [w] = await db.select().from(writeLimits).where(and(eq(writeLimits.userId, "a"), eq(writeLimits.bucket, "tv")));
    expect(w.count).toBeGreaterThan(WRITE_LIMITS.tv);
  });
});
