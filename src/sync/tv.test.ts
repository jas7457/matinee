import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import type { TmdbTvDetails } from "../lib/tmdb";

vi.mock("../lib/tmdb", async (orig) => ({
  ...(await orig<typeof import("../lib/tmdb")>()),
  getTv: vi.fn(),
  discoverTv: vi.fn(),
  getTvGenres: vi.fn(async () => [{ id: 18, name: "Drama" }, { id: 10764, name: "Reality" }, { id: 10767, name: "Talk" }]),
  getTvProviders: vi.fn(async () => [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.png", display_priority: 1 }]),
}));
vi.mock("../lib/mdblist", async (orig) => ({ ...(await orig<typeof import("../lib/mdblist")>()), fetchBatch: vi.fn() }));
vi.mock("../lib/poster-color", async (orig) => ({ ...(await orig<typeof import("../lib/poster-color")>()), fetchPosterPalette: vi.fn(async () => null) }));

import * as tmdb from "../lib/tmdb";
import * as mdb from "../lib/mdblist";
import type { SyncDb } from "./run";
import { buildQueue, dueShowRatings, runShowRatings, runTvSync, syncShow } from "./tv";

const { shows, showAvailability, showGenres, showRatings, syncState, tvGenres } = schema;
const today = todayUS();
const day = (n: number) => addDays(today, n);
const getTv = vi.mocked(tmdb.getTv);
const discoverTv = vi.mocked(tmdb.discoverTv);
const fetchBatch = vi.mocked(mdb.fetchBatch);

/** A TMDB /tv/{id} response. */
function tv(id: number, o: Partial<TmdbTvDetails> = {}): TmdbTvDetails {
  return {
    id, name: `Show ${id}`, original_name: `Show ${id}`, original_language: "en", overview: "x", first_air_date: "2022-06-23", last_air_date: day(-100),
    status: "Returning Series", type: "Scripted", episode_run_time: [45], vote_count: 500, popularity: 30,
    genres: [{ id: 18, name: "Drama" }], networks: [{ id: 213, name: "Netflix" }],
    seasons: [
      { season_number: 0, air_date: "2022-01-01", episode_count: 4 },
      { season_number: 1, air_date: "2022-06-23", episode_count: 8 },
      { season_number: 2, air_date: day(-100), episode_count: 10 },
    ],
    "watch/providers": { results: { US: { flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.png" }] } } },
    content_ratings: { results: [{ iso_3166_1: "US", rating: "TV-MA" }] },
    external_ids: { imdb_id: `tt${id}` },
    videos: { results: [{ key: "abcdefghijk", site: "YouTube", type: "Trailer", official: true }] },
    recommendations: { results: [{ id: 2 }, { id: 3 }] },
    ...o,
  };
}

let db: SyncDb;
beforeAll(async () => {
  const d = drizzle(mkdtempSync(join(tmpdir(), "pg-tv-")), { schema });
  await migrate(d, { migrationsFolder: "./drizzle" });
  db = d as unknown as SyncDb;
});
beforeEach(async () => {
  vi.clearAllMocks();
  await db.delete(showRatings);
  await db.delete(shows);
  await db.delete(syncState);
});
const row = async (id: number) => (await db.select().from(shows).where(eq(shows.tmdbId, id)))[0];
const state = async (key: string) => (await db.select().from(syncState).where(eq(syncState.key, key)))[0]?.value as Record<string, number | string> | undefined;

describe("syncShow", () => {
  it("stores the show with computed season dates, genres, networks and availability", async () => {
    getTv.mockResolvedValueOnce(tv(1, { next_episode_to_air: { air_date: day(3), season_number: 2, episode_number: 9 } }));
    await syncShow(db, 1);
    const s = await row(1);
    expect(s).toMatchObject({
      name: "Show 1", sortName: "show 1", status: "Returning Series", type: "Scripted", contentRating: "TV-MA", imdbId: "tt1", trailerKey: "abcdefghijk",
      numberOfSeasons: 2, numberOfEpisodes: 18, episodeRunTime: 45, latestSeasonNumber: 2, latestSeasonAirDate: day(-100),
      nextSeasonNumber: null, nextSeasonAirDate: null, nextEpisodeAirDate: day(3), isAvailable: true, isListed: true, firstSeenAvailable: today,
      recommendedIds: [2, 3],
    });
    expect(s.networks).toEqual([{ id: 213, name: "Netflix", logo: null, service: "netflix" }]);
    expect(s.seasons).toEqual([{ n: 1, airDate: "2022-06-23", episodes: 8 }, { n: 2, airDate: day(-100), episodes: 10 }]);
    expect((await db.select().from(showGenres).where(eq(showGenres.showId, 1))).map((g) => g.genreId)).toEqual([18]);
    expect((await db.select().from(showAvailability).where(eq(showAvailability.showId, 1))).map((a) => [a.providerId, a.type])).toEqual([[8, "flatrate"]]);
    expect((await db.select().from(tvGenres)).some((g) => g.id === 18)).toBe(true);
  });

  it("an announced next season is stored as next (and the show is both Now and Soon material)", async () => {
    getTv.mockResolvedValueOnce(tv(2, { seasons: [{ season_number: 1, air_date: "2022-06-23", episode_count: 8 }, { season_number: 2, air_date: day(40), episode_count: 8 }] }));
    await syncShow(db, 2);
    expect(await row(2)).toMatchObject({ latestSeasonNumber: 1, nextSeasonNumber: 2, nextSeasonAirDate: day(40), numberOfSeasons: 1, isAvailable: true, isListed: true });
  });

  it("a re-sync replaces availability and genres; losing every service makes it unavailable and unlisted", async () => {
    getTv.mockResolvedValueOnce(tv(3));
    await syncShow(db, 3);
    getTv.mockResolvedValueOnce(tv(3, { "watch/providers": { results: { US: {} } }, genres: [{ id: 10764, name: "Reality" }] }));
    await syncShow(db, 3);
    expect(await row(3)).toMatchObject({ isAvailable: false, isListed: false, firstSeenAvailable: today });
    expect(await db.select().from(showAvailability).where(eq(showAvailability.showId, 3))).toEqual([]);
    expect((await db.select().from(showGenres).where(eq(showGenres.showId, 3))).map((g) => g.genreId)).toEqual([10764]);
  });

  it("skips News / Talk / Soap shows and adult ones; keeps Reality", async () => {
    getTv.mockResolvedValueOnce(tv(4, { genres: [{ id: 10767, name: "Talk" }] }));
    getTv.mockResolvedValueOnce(tv(5, { genres: [{ id: 10764, name: "Reality" }] }));
    getTv.mockResolvedValueOnce(tv(6, { adult: true }));
    for (const id of [4, 5, 6]) await syncShow(db, id);
    expect([(await row(4)).isListed, (await row(5)).isListed, (await row(6)).isListed]).toEqual([false, true, false]);
  });

  it("an old show with few votes isn't listed, a series premiere not yet on a service is (when popular enough)", async () => {
    getTv.mockResolvedValueOnce(tv(7, { first_air_date: "2012-01-01", vote_count: 20, popularity: 1, last_air_date: day(-900), seasons: [{ season_number: 1, air_date: "2012-01-01", episode_count: 8 }] }));
    getTv.mockResolvedValueOnce(tv(8, { first_air_date: day(60), last_air_date: null, status: "Planned", vote_count: 0, popularity: 12, "watch/providers": { results: {} }, seasons: [{ season_number: 1, air_date: day(60), episode_count: 8 }] }));
    await syncShow(db, 7);
    await syncShow(db, 8);
    expect((await row(7)).isListed).toBe(false);
    expect(await row(8)).toMatchObject({ isListed: true, isAvailable: false, nextSeasonNumber: 1, nextSeasonAirDate: day(60), numberOfSeasons: null, latestSeasonAirDate: null });
  });

  it("a TMDB 404 hides the show", async () => {
    getTv.mockResolvedValueOnce(tv(9));
    await syncShow(db, 9);
    getTv.mockRejectedValueOnce(new tmdb.TmdbError("gone", 404));
    await syncShow(db, 9);
    expect(await row(9)).toMatchObject({ isAvailable: false, isListed: false });
  });
});

describe("tiered refresh queue", () => {
  const base = { name: "x", sortName: "x" };
  it("queues tracked shows by tier, unknown candidates, and stale untracked ones", async () => {
    const now = new Date();
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
    await db.insert(shows).values([
      { ...base, tmdbId: 1, isListed: true, isAvailable: true, status: "Returning Series", latestSeasonAirDate: day(-10), detailsFetchedAt: ago(2) }, // airing: every run
      { ...base, tmdbId: 2, isListed: true, isAvailable: true, status: "Returning Series", latestSeasonAirDate: day(-400), detailsFetchedAt: ago(24) }, // returning, fetched a day ago: not due
      { ...base, tmdbId: 3, isListed: true, isAvailable: true, status: "Returning Series", latestSeasonAirDate: day(-400), detailsFetchedAt: ago(24 * 4) }, // returning: due
      { ...base, tmdbId: 4, isListed: true, isAvailable: true, status: "Ended", latestSeasonAirDate: day(-900), detailsFetchedAt: ago(24 * 3) }, // ended: not due
      { ...base, tmdbId: 5, isListed: true, isAvailable: true, status: "Ended", latestSeasonAirDate: day(-900), detailsFetchedAt: ago(24 * 8) }, // ended: due
      { ...base, tmdbId: 6, isListed: false, isAvailable: false, status: "Ended", detailsFetchedAt: ago(24 * 10) }, // untracked + stale, seen by discover
      { ...base, tmdbId: 7, isListed: false, isAvailable: false, status: "Ended", detailsFetchedAt: ago(24) }, // untracked + fresh: skipped
      { ...base, tmdbId: 8, isListed: false, isAvailable: false, status: "Ended", detailsFetchedAt: ago(24 * 10) }, // untracked, not discovered: skipped
    ]);
    const q = await buildQueue(db, [1, 2, 6, 7, 99, 100], now);
    expect(q).toEqual([1, 3, 5, 99, 100, 6]); // due tracked first, then unknown, then stale untracked
  });
});

describe("MDBList show scores: queue, budget, relisting", () => {
  const mdbItem = (id: number, over: Record<string, unknown> = {}) => ({
    ids: { tmdb: id },
    ratings: [{ source: "tomatoes", value: 90, score: 90, votes: 200 }, { source: "popcorn", value: 80, score: 80, votes: 5000 }, { source: "imdb", value: 8.1, score: 81, votes: 100000 }],
    ...over,
  });
  const add = (id: number, o: Partial<typeof shows.$inferInsert> = {}) =>
    db.insert(shows).values({ tmdbId: id, name: `S${id}`, sortName: `s${id}`, isAvailable: true, isListed: true, firstAirDate: "2022-01-01", latestSeasonAirDate: day(-5), status: "Returning Series", tmdbPopularity: id, ...o });

  it("rates due shows in one batch call, stores scores, schedules the next refresh by activity and counts the calls", async () => {
    await add(1);
    await add(2, { latestSeasonAirDate: day(-1500), status: "Ended", lastAirDate: day(-1500) }); // long ended: a blank answer waits the full 90 days (a recent show retries in 14, see rt-recovery.test.ts)
    // the mocked fetchBatch doesn't count requests itself: emulate the one call
    fetchBatch.mockImplementationOnce(async () => { mdb.mdbState.requests++; return [mdbItem(1)]; });
    const r = await runShowRatings(db, Date.now() + 60_000);
    expect(fetchBatch).toHaveBeenCalledWith(expect.arrayContaining([1, 2]), "show");
    expect(r.fetched).toBe(2);
    const r1 = (await db.select().from(showRatings).where(eq(showRatings.showId, 1)))[0];
    expect(r1).toMatchObject({ rtCritic: 90, rtCriticCount: 200, rtAudience: 80, imdbRating: 8.1, imdbVotes: 100000 });
    // active show: refreshed in 2 days; unknown to MDBList: an empty row (not asked again for a month+)
    expect(Math.round((r1.nextRefreshAt!.getTime() - r1.fetchedAt!.getTime()) / 86_400_000)).toBe(2);
    const r2 = (await db.select().from(showRatings).where(eq(showRatings.showId, 2)))[0];
    expect(r2.rtCritic).toBeNull();
    expect(Math.round((r2.nextRefreshAt!.getTime() - r2.fetchedAt!.getTime()) / 86_400_000)).toBe(90);
    expect((await state("mdblist_tv_usage"))!.count).toBeGreaterThanOrEqual(1);
    expect((await state("mdblist_usage"))!.count).toBe((await state("mdblist_tv_usage"))!.count);
  });

  it("does not call MDBList once TV's own daily allowance (250) or the shared cap (950) is used", async () => {
    await add(1);
    const d = new Date().toISOString().slice(0, 10);
    await db.insert(syncState).values({ key: "mdblist_tv_usage", value: { date: d, count: 250 } });
    expect((await runShowRatings(db, Date.now() + 60_000)).fetched).toBe(0);
    await db.update(syncState).set({ value: { date: d, count: 10 } }).where(eq(syncState.key, "mdblist_tv_usage"));
    await db.insert(syncState).values({ key: "mdblist_usage", value: { date: d, count: 950 } });
    expect((await runShowRatings(db, Date.now() + 60_000)).fetched).toBe(0);
    expect(fetchBatch).not.toHaveBeenCalled();
    // yesterday's counters don't count
    await db.update(syncState).set({ value: { date: "2020-01-01", count: 950 } }).where(eq(syncState.key, "mdblist_usage"));
    fetchBatch.mockImplementationOnce(async () => { mdb.mdbState.requests++; return [mdbItem(1)]; });
    expect((await runShowRatings(db, Date.now() + 60_000)).fetched).toBe(1);
  });

  it("queue: only shows on a service or with an announced premiere; unrated first; not adult / excluded genres / old", async () => {
    await add(1); // due
    await add(2, { isAvailable: false, isListed: false }); // unavailable, nothing announced
    await add(3, { isAvailable: false, isListed: true, nextSeasonAirDate: day(30) }); // announced
    await add(4, { adult: true });
    await add(5, { firstAirDate: "1990-01-01", lastAirDate: "1995-01-01", latestSeasonAirDate: "1994-01-01" }); // before the catalog
    await add(6); // News/Talk genre
    await db.insert(showGenres).values({ showId: 6, genreId: 10767 }).catch(() => undefined);
    await db.insert(tvGenres).values({ id: 10767, name: "Talk" }).onConflictDoNothing();
    await db.insert(showGenres).values({ showId: 6, genreId: 10767 }).onConflictDoNothing();
    await add(7); // already rated, next refresh in the future
    await db.insert(showRatings).values({ showId: 7, fetchedAt: new Date(), nextRefreshAt: new Date(Date.now() + 86_400_000) });
    await add(8); // rated, due
    await db.insert(showRatings).values({ showId: 8, fetchedAt: new Date(Date.now() - 9e8), nextRefreshAt: new Date(Date.now() - 1000) });
    const due = (await dueShowRatings(db, 100)).map((d) => d.id);
    expect(due.sort()).toEqual([1, 3, 8]);
    expect((await dueShowRatings(db, 100))[0].id).not.toBe(8); // never-rated shows go before refreshes
  });

  it("IMDb votes can make a show with few TMDB votes listed (relist after ratings)", async () => {
    await add(1, { firstAirDate: "2012-05-01", tmdbVoteCount: 20, tmdbPopularity: 1, isListed: false, latestSeasonAirDate: day(-5) });
    fetchBatch.mockImplementationOnce(async () => { mdb.mdbState.requests++; return [mdbItem(1)]; });
    await runShowRatings(db, Date.now() + 60_000);
    expect((await row(1)).isListed).toBe(true);
  });
});

describe("runTvSync: resumable cycle", () => {
  it("discovers, fetches details, rates, and rests until the next cycle", async () => {
    discoverTv.mockImplementation(async (p) => ({
      page: p.page, total_pages: 1, total_results: 2,
      results: p.firstAirFrom === `${today.slice(0, 4)}-01-01` ? [{ id: 11, name: "A", popularity: 50, vote_count: 100 }, { id: 12, name: "B", popularity: 40, vote_count: 80 }] : [],
    }));
    getTv.mockImplementation(async (id) => tv(id));
    fetchBatch.mockImplementation(async (ids) => { mdb.mdbState.requests++; return ids.map((i) => ({ ids: { tmdb: i }, ratings: [{ source: "imdb", value: 7, score: 70, votes: 9000 }] })); });
    const s = await runTvSync(db, { deadline: Date.now() + 120_000 });
    expect(s).toMatchObject({ phase: "done", finished: true, discovered: 2, detailed: 2, failed: 0, tracked: 2, listed: 2, now: 2, rated: 2 });
    expect(s.mdblistCallsTv).toBe(1);
    expect(getTv).toHaveBeenCalledTimes(2);
    expect((await state("tv_sync"))!.phase).toBe("done");

    // A second run right away is a no-op for discovery (the cycle just finished).
    discoverTv.mockClear();
    const again = await runTvSync(db, { deadline: Date.now() + 120_000 });
    expect(discoverTv).not.toHaveBeenCalled();
    expect(again.finished).toBe(true);
    // --force starts a new cycle: discovery again, only due tracked shows re-fetched (airing tier: both were fetched an instant ago but 'returning' w/ season 100 days ago → not due)
    getTv.mockClear();
    await runTvSync(db, { deadline: Date.now() + 120_000, force: true });
    expect(discoverTv).toHaveBeenCalled();
    expect(getTv).not.toHaveBeenCalled();
  });

  it("stops at the deadline with the queue saved, and a later run continues it", async () => {
    discoverTv.mockImplementation(async (p) => ({
      page: p.page, total_pages: 1, total_results: 3,
      results: p.firstAirFrom === `${today.slice(0, 4)}-01-01` ? [21, 22, 23].map((id) => ({ id, name: `S${id}`, popularity: 50, vote_count: 100 })) : [],
    }));
    getTv.mockImplementation(async (id) => tv(id));
    fetchBatch.mockImplementation(async () => []);
    // Discovery is complete, then the deadline hits before any detail is fetched.
    const first = await runTvSync(db, { deadline: Date.now() + 2 });
    expect(["discover", "details"]).toContain(first.phase);
    expect(first.finished).toBe(false);
    for (let i = 0; i < 20 && !(await runTvSync(db, { deadline: Date.now() + 60_000 })).finished; i++);
    expect(getTv).toHaveBeenCalledTimes(3);
    expect((await db.select().from(shows)).length).toBe(3);
  });
});
