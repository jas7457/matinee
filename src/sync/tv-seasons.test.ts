import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import { fakeTmdb, makeDb, mkShow, mkUser, seedSeasons, tmdbSeasons } from "../test/tv-helpers";
import type { SyncDb } from "./run";
import { getShowSeasons, planRefresh, pruneSeasonCache, readShowSeasons, refreshShowSeasons, SEASONS_VIEW_DAILY_BUDGET, trackedShowIds } from "./tv-seasons";

const { showSeasons, showEpisodes, userTitles, userEpisodeWatches, syncState, shows } = schema;
const today = todayUS();
const day = (n: number) => addDays(today, n);
const DAY = 86_400_000;

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("tv-seasons");
});
beforeEach(async () => {
  for (const t of [userEpisodeWatches, userTitles, showEpisodes, showSeasons, syncState, shows, schema.user]) await db.delete(t);
  await mkUser(db, "a");
  await mkShow(db, 1);
});

describe("refreshShowSeasons / storeShowSeasons", () => {
  it("first fetch: seasons (specials included), episodes, everything baseline; one TMDB request", async () => {
    const tm = fakeTmdb({ 1: tmdbSeasons({ 0: [day(-300)], 1: [day(-200), day(-193)], 2: [day(-20), day(-13), day(-6)] }) });
    expect(await refreshShowSeasons(db, 1, { fetch: tm })).toBe("fetched");
    expect(tm.calls).toHaveLength(1);
    const { seasons, episodes } = await readShowSeasons(db, 1);
    expect(seasons.map((s) => [s.seasonNumber, s.name, s.episodeCount, s.baseline])).toEqual([[0, "Specials", 1, true], [1, "Season 1", 2, true], [2, "Season 2", 3, true]]);
    expect(episodes).toHaveLength(6);
    expect(episodes[3]).toMatchObject({ seasonNumber: 2, episodeNumber: 1, name: "Ep 2x1", airDate: day(-20), runtime: 45 });
    expect(seasons.every((s) => s.fetchedAt && s.checkedAt)).toBe(true);
  });

  it("TMDB renumbering / retitling / redating a season's episodes sends it back to OMDb (ratings_fetched_at = NULL); an identical re-read doesn't", async () => {
    const data = { 1: tmdbSeasons({ 1: [day(-200), day(-193)], 2: [day(-20), day(-13)] }) };
    const tm = fakeTmdb(data);
    await refreshShowSeasons(db, 1, { fetch: tm, force: true });
    const stamp = new Date();
    await db.update(showSeasons).set({ ratingsFetchedAt: stamp }).where(eq(showSeasons.showId, 1));
    await refreshShowSeasons(db, 1, { fetch: tm, force: true }); // same data
    expect((await readShowSeasons(db, 1)).seasons.map((s) => s.ratingsFetchedAt)).toEqual([stamp, stamp]);
    // season 2: its two episodes swap dates (a renumbering); season 1 unchanged
    data[1] = tmdbSeasons({ 1: [day(-200), day(-193)], 2: [day(-13), day(-20)] });
    await refreshShowSeasons(db, 1, { fetch: tm, force: true });
    expect((await readShowSeasons(db, 1)).seasons.map((s) => [s.seasonNumber, s.ratingsFetchedAt])).toEqual([[1, stamp], [2, null]]);
    // an episode added to season 1 changes its map too
    await db.update(showSeasons).set({ ratingsFetchedAt: stamp }).where(eq(showSeasons.showId, 1));
    data[1] = tmdbSeasons({ 1: [day(-200), day(-193), day(-186)], 2: [day(-13), day(-20)] });
    await refreshShowSeasons(db, 1, { fetch: tm, force: true });
    expect((await readShowSeasons(db, 1)).seasons.map((s) => [s.seasonNumber, s.ratingsFetchedAt])).toEqual([[1, null], [2, stamp]]);
  });

  it("a show we don't have, or TMDB 404: 'missing', nothing stored", async () => {
    const tm = fakeTmdb({});
    expect(await refreshShowSeasons(db, 99, { fetch: tm })).toBe("missing");
    expect(tm.calls).toHaveLength(0);
    expect(await refreshShowSeasons(db, 1, { fetch: tm })).toBe("missing");
    expect(await readShowSeasons(db, 1)).toEqual({ seasons: [], episodes: [] });
  });

  it("a fresh cache is left alone; an airing season is re-read daily, the others weekly", async () => {
    const data = { 1: tmdbSeasons({ 1: [day(-200), day(-193)], 2: [day(-10), day(-3), day(4)] }) };
    const tm = fakeTmdb(data);
    const t0 = new Date();
    await refreshShowSeasons(db, 1, { fetch: tm, now: t0 });
    tm.calls.length = 0;
    expect(await refreshShowSeasons(db, 1, { fetch: tm, now: new Date(t0.getTime() + 3_600_000) })).toBe("fresh");
    expect(tm.calls).toHaveLength(0);
    // A day later: the airing season 2 (and the season list) only.
    expect(await refreshShowSeasons(db, 1, { fetch: tm, now: new Date(t0.getTime() + DAY + 60_000) })).toBe("fetched");
    expect(tm.calls).toEqual([{ id: 1, nums: [2] }]);
    // A week later: season 1 too.
    tm.calls.length = 0;
    await refreshShowSeasons(db, 1, { fetch: tm, now: new Date(t0.getTime() + 8 * DAY) });
    expect(tm.calls[0].nums.sort()).toEqual([1, 2]);
  });

  it("episodes are replaced (removed ones disappear) and watches are never touched", async () => {
    const data = { 1: tmdbSeasons({ 1: [day(-5), day(-4), day(-3)] }) };
    const tm = fakeTmdb(data);
    await refreshShowSeasons(db, 1, { fetch: tm });
    await db.insert(userEpisodeWatches).values({ userId: "a", showId: 1, seasonNumber: 1, episodeNumber: 3 });
    data[1] = tmdbSeasons({ 1: [day(-5), day(-4)] }); // TMDB drops episode 3
    await refreshShowSeasons(db, 1, { fetch: tm, force: true });
    expect((await readShowSeasons(db, 1)).episodes.map((e) => e.episodeNumber)).toEqual([1, 2]);
    expect(await db.select().from(userEpisodeWatches)).toHaveLength(1);
  });

  it("new season later = announced (not baseline); a season that gets its first date later too; removed seasons go away", async () => {
    const data: Record<number, ReturnType<typeof tmdbSeasons>> = { 1: tmdbSeasons({ 1: [day(-200)], 2: [day(-20)] }, {}) };
    const tm = fakeTmdb(data);
    const t0 = new Date();
    await refreshShowSeasons(db, 1, { fetch: tm, now: t0 });
    // Season 3 shows up dated, season 4 undated.
    data[1] = tmdbSeasons({ 1: [day(-200)], 2: [day(-20)], 3: [day(60)], 4: [] }, { dates: { 4: null } });
    const t1 = new Date(t0.getTime() + 4 * DAY);
    await refreshShowSeasons(db, 1, { fetch: tm, now: t1 });
    let by = new Map((await readShowSeasons(db, 1)).seasons.map((s) => [s.seasonNumber, s]));
    expect(by.get(1)!.baseline && by.get(2)!.baseline).toBe(true);
    expect(by.get(3)).toMatchObject({ baseline: false, airDate: day(60) });
    expect(by.get(3)!.datedSeenAt!.getTime()).toBe(t1.getTime());
    expect(by.get(4)).toMatchObject({ baseline: false, airDate: null, datedSeenAt: null });
    // Season 4 gets a date; season 1 vanishes from TMDB's list.
    data[1] = tmdbSeasons({ 2: [day(-20)], 3: [day(60)], 4: [day(200)] });
    const t2 = new Date(t0.getTime() + 8 * DAY);
    await refreshShowSeasons(db, 1, { fetch: tm, now: t2, force: true });
    by = new Map((await readShowSeasons(db, 1)).seasons.map((s) => [s.seasonNumber, s]));
    expect(by.has(1)).toBe(false);
    expect(by.get(4)).toMatchObject({ baseline: false, airDate: day(200) });
    expect(by.get(4)!.datedSeenAt!.getTime()).toBe(t2.getTime());
    expect(by.get(3)!.datedSeenAt!.getTime()).toBe(t1.getTime()); // keeps the day we first saw it dated
    expect((await db.select().from(showEpisodes).where(eq(showEpisodes.seasonNumber, 1)))).toHaveLength(0);
  });

  it("a season TBA at the first store that gets a date later is announced (not baseline)", async () => {
    const data = { 1: tmdbSeasons({ 1: [day(-100)], 2: [] }, { dates: { 2: null } }) };
    const tm = fakeTmdb(data);
    await refreshShowSeasons(db, 1, { fetch: tm });
    expect((await readShowSeasons(db, 1)).seasons.find((s) => s.seasonNumber === 2)).toMatchObject({ baseline: true, datedSeenAt: null });
    data[1] = tmdbSeasons({ 1: [day(-100)], 2: [day(90)] });
    await refreshShowSeasons(db, 1, { fetch: tm, force: true });
    expect((await readShowSeasons(db, 1)).seasons.find((s) => s.seasonNumber === 2)).toMatchObject({ baseline: false, airDate: day(90) });
  });

  it("more than 20 seasons need a second request", async () => {
    const spec: Record<number, (string | null)[]> = {};
    for (let n = 1; n <= 25; n++) spec[n] = [day(-n)];
    const tm = fakeTmdb({ 1: tmdbSeasons(spec) });
    await mkShow(db, 1, { numberOfSeasons: 25 });
    await refreshShowSeasons(db, 1, { fetch: tm });
    expect(tm.calls).toHaveLength(2);
    expect((await readShowSeasons(db, 1)).episodes).toHaveLength(25);
  });
});

describe("planRefresh", () => {
  it("ended shows' lists are weekly, returning ones every 3 days", () => {
    const now = new Date("2025-06-15T12:00:00Z");
    const s = (checked: string) => [{ seasonNumber: 1, airDate: "2020-01-01", checkedAt: new Date(checked), fetchedAt: new Date(checked) }];
    const last = new Map([[1, "2020-02-01"]]);
    expect(planRefresh({ status: "Ended", seasons: s("2025-06-10T12:00:00Z"), last, today: "2025-06-15", now }).listDue).toBe(false);
    expect(planRefresh({ status: "Returning Series", seasons: s("2025-06-10T12:00:00Z"), last, today: "2025-06-15", now }).listDue).toBe(true);
    expect(planRefresh({ status: "Ended", seasons: s("2025-06-07T12:00:00Z"), last, today: "2025-06-15", now })).toEqual({ listDue: true, dueSeasons: [1] });
  });
});

describe("getShowSeasons (on-demand)", () => {
  it("fills a tracked show, then serves the cache", async () => {
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 1, status: "watching" });
    const tm = fakeTmdb({ 1: tmdbSeasons({ 1: [day(-9), day(-2)] }) });
    const r = await getShowSeasons(db, 1, { fetch: tm });
    expect(r.episodes).toHaveLength(2);
    await getShowSeasons(db, 1, { fetch: tm });
    expect(tm.calls).toHaveLength(1);
  });

  it("an untracked show is filled within the daily budget only; then it returns nothing without calling TMDB", async () => {
    const tm = fakeTmdb({ 1: tmdbSeasons({ 1: [day(-9)] }) });
    await db.insert(syncState).values({ key: "ondemand_show_seasons", value: { date: new Date().toISOString().slice(0, 10), count: SEASONS_VIEW_DAILY_BUDGET } });
    expect(await getShowSeasons(db, 1, { fetch: tm })).toEqual({ seasons: [], episodes: [] });
    expect(tm.calls).toHaveLength(0);
    // A tracked show ignores the budget.
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 1, status: "want_to_watch" });
    expect((await getShowSeasons(db, 1, { fetch: tm })).episodes).toHaveLength(1);
  });

  it("a TMDB failure falls back to what is stored", async () => {
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 1, status: "watching" });
    await seedSeasons(db, 1, { 1: [day(-9)] }, new Date(Date.now() - 3 * DAY));
    const boom = async () => {
      throw new Error("network down");
    };
    const r = await getShowSeasons(db, 1, { fetch: boom as never });
    expect(r.episodes).toHaveLength(1);
  });
});

describe("pruneSeasonCache / trackedShowIds", () => {
  it("drops idle untracked shows only; tracked and recently checked ones stay", async () => {
    for (const id of [2, 3, 4]) await mkShow(db, id);
    const old = new Date(Date.now() - 60 * DAY);
    await seedSeasons(db, 1, { 1: [day(-9)] }, old); // idle + untracked → dropped
    await seedSeasons(db, 2, { 1: [day(-9)] }, old); // idle but tracked by a shelf row
    await seedSeasons(db, 3, { 1: [day(-9)] }, old); // idle but someone watched an episode
    await seedSeasons(db, 4, { 1: [day(-9)] }, new Date()); // recent
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 2, status: "watching" });
    await db.insert(userEpisodeWatches).values({ userId: "a", showId: 3, seasonNumber: 1, episodeNumber: 1 });
    expect((await trackedShowIds(db)).sort()).toEqual([2, 3]);
    expect(await pruneSeasonCache(db)).toBe(1);
    const left = [...new Set((await db.select().from(showSeasons)).map((s) => s.showId))].sort();
    expect(left).toEqual([2, 3, 4]);
    expect((await db.select().from(showEpisodes)).map((e) => e.showId).sort()).toEqual([2, 3, 4]);
  });
});
