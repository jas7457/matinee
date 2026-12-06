/** The blank-value guard (a refresh never wipes a score) and the Tomatometer recovery (re-fetch of the Nov 23–24 blank RT values). */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { addDays, todayUS } from "../lib/format";

vi.mock("../lib/mdblist", async (orig) => ({ ...(await orig<typeof import("../lib/mdblist")>()), fetchBatch: vi.fn() }));

import * as mdb from "../lib/mdblist";
import { parseRatings, type ParsedRatings } from "../lib/mdblist";
import { SYNC_CONFIG } from "./config";
import { nextRefreshAt, rtBlankRetryDays } from "./logic";
import { fetchRatingsOnDemand } from "./ondemand";
import { dueForRatings, runRatings, type SyncDb } from "./run";
import { nextShowRefreshAt } from "./tv-logic";
import { dueShowRatings, runShowRatings } from "./tv";
import { fetchShowRatingsOnDemand } from "./tv-ondemand";

const { movies, ratings, shows, showRatings, syncState } = schema;
const fetchBatch = vi.mocked(mdb.fetchBatch);
const DAY = 86_400_000;
const far = () => Date.now() + 60_000;
const today = new Date().toISOString().slice(0, 10);
const before = new Date("2026-11-24T10:00:00Z"); // the bulk fetch
const NOW = new Date("2026-12-05T12:00:00Z");

const blank = (): ParsedRatings => parseRatings([]);
const full: ParsedRatings = {
  rtCritic: 96, rtCriticCount: 203, rtAudience: 89, rtAudienceCount: 5000, imdbRating: 8.1, imdbVotes: 900000, metacritic: 75, metacriticCount: 40,
  letterboxd: 4.1, letterboxdVotes: 3000, tmdbScore: 80, tmdbVotes: 100, rtUrl: "/m/catch_me_if_you_can",
};
const items = (...rows: { id: number; ratings: { source: string; value?: number; score?: number; votes?: number; url?: string }[] }[]) =>
  rows.map((r) => ({ ids: { tmdb: r.id }, ratings: r.ratings }));
/** The mocked fetchBatch doesn't count requests itself: emulate the one call. */
const answer = (fn: (ids: number[]) => ReturnType<typeof items>) =>
  fetchBatch.mockImplementation(async (ids) => {
    mdb.mdbState.requests++;
    return fn(ids);
  });
const tomatoes = (score: number, votes = 100, url?: string) => ({ source: "tomatoes", value: score, score, votes, url });

describe("mergeRatings (pure)", () => {
  it("never replaces a stored value with null, field by field", () => {
    const fresh = { ...blank(), imdbRating: 8.3, imdbVotes: 910000 };
    expect(mdb.mergeRatings(full, fresh)).toEqual({ ...full, imdbRating: 8.3, imdbVotes: 910000 });
    // a fully blank answer keeps everything
    expect(mdb.mergeRatings(full, blank())).toEqual(full);
  });
  it("a new value wins, a new count too; nothing stored yet = the fresh values", () => {
    expect(mdb.mergeRatings(full, { ...blank(), rtCritic: 90, rtCriticCount: 210, rtUrl: "/m/x" })).toMatchObject({ rtCritic: 90, rtCriticCount: 210, rtUrl: "/m/x", rtAudience: 89 });
    expect(mdb.mergeRatings(null, blank())).toEqual(blank());
    expect(mdb.mergeRatings(undefined, { ...blank(), rtCritic: 1 }).rtCritic).toBe(1);
    // a stored 0 is a value too (RT 0%), not "blank"
    expect(mdb.mergeRatings({ ...full, rtCritic: 0 }, blank()).rtCritic).toBe(0);
  });
});

describe("short retry for a blank Tomatometer (pure)", () => {
  it("recent releases and titles with ≥ 10 Metacritic reviews retry in 14 days; others keep their tier", () => {
    const r = (rtCritic: number | null, metacriticCount: number | null) => ({ rtCritic, metacriticCount });
    expect(rtBlankRetryDays(r(null, null), "2025-06-01", NOW)).toBe(14); // released < 2 years ago
    expect(rtBlankRetryDays(r(null, 12), "2010-06-01", NOW)).toBe(14); // old but critics reviewed it
    expect(rtBlankRetryDays(r(null, 9), "2010-06-01", NOW)).toBeNull();
    expect(rtBlankRetryDays(r(null, null), "2024-01-01", NOW)).toBeNull(); // older than 2 years
    expect(rtBlankRetryDays(r(null, null), "2027-01-01", NOW)).toBeNull(); // not out yet
    expect(rtBlankRetryDays(r(88, 50), "2026-01-01", NOW)).toBeNull(); // has a score
    expect(rtBlankRetryDays(r(null, null), null, NOW)).toBeNull();
    // movies
    const days = (d: Date) => Math.round((d.getTime() - NOW.getTime()) / DAY);
    expect(days(nextRefreshAt("2010-06-01", NOW))).toBe(90);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, { rtCritic: null, metacriticCount: 30 }))).toBe(14);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, { rtCritic: 80, metacriticCount: 30 }))).toBe(90);
    expect(days(nextRefreshAt("2026-12-01", NOW, SYNC_CONFIG, false, false, { rtCritic: null, metacriticCount: null }))).toBe(2); // never longer than its tier
    // shows
    const show = { status: "Ended", latestSeasonAirDate: "2012-01-01", lastAirDate: "2012-01-01", nextSeasonAirDate: null, nextEpisodeAirDate: null };
    expect(days(nextShowRefreshAt(show, NOW))).toBe(90);
    expect(days(nextShowRefreshAt(show, NOW, SYNC_CONFIG, { rtCritic: null, metacriticCount: 11 }))).toBe(14);
    expect(days(nextShowRefreshAt({ ...show, lastAirDate: "2025-09-01", latestSeasonAirDate: "2025-09-01" }, NOW, SYNC_CONFIG, { rtCritic: null, metacriticCount: null }))).toBe(14);
  });
});

describe("movies: guard + recovery (PGlite, MDBList mocked)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-rtr-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    fetchBatch.mockReset();
    await db.delete(ratings);
    await db.delete(movies);
    await db.delete(syncState);
  });
  const movie = (id: number, o: Partial<typeof movies.$inferInsert> = {}) =>
    db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, isAvailable: true, isListed: true, firstUsReleaseDate: "2010-02-01", homeReleaseDate: "2010-06-01", ...o });
  const rated = (id: number, o: Partial<typeof ratings.$inferInsert> = {}) =>
    db.insert(ratings).values({ movieId: id, fetchedAt: before, nextRefreshAt: new Date(Date.now() + 80 * DAY), ...o });
  const get = async (id: number) => (await db.select().from(ratings).where(eq(ratings.movieId, id)))[0];
  const state = async (key: string) => (await db.select().from(syncState).where(eq(syncState.key, key)))[0]?.value as { date: string; count: number } | undefined;

  it("a refresh that comes back blank keeps every stored score, count and URL, and still updates fetched_at", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [] }))));
    expect((await runRatings(db, far())).fetched).toBe(1);
    const r = await get(1);
    expect(r).toMatchObject(full);
    expect(r.fetchedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    // MDBList doesn't know the movie at all (missing from the answer): same
    await db.update(ratings).set({ nextRefreshAt: new Date(Date.now() - 1000) }).where(eq(ratings.movieId, 1));
    answer(() => []);
    await runRatings(db, far());
    expect(await get(1)).toMatchObject(full);
  });

  it("a partial answer updates what it has and keeps the rest", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [{ source: "imdb", value: 8.4, score: 84, votes: 950000 }, tomatoes(97, 210)] }))));
    await runRatings(db, far());
    expect(await get(1)).toMatchObject({ ...full, imdbRating: 8.4, imdbVotes: 950000, rtCritic: 97, rtCriticCount: 210, rtUrl: full.rtUrl });
  });

  it("the recovery queue: listed movies with a blank Tomatometer fetched before the bulk-fetch cutoff, most IMDb-voted first", async () => {
    await movie(1); await rated(1, { imdbVotes: 100 }); // in
    await movie(2); await rated(2, { imdbVotes: 5000 }); // in, first
    await movie(3); await rated(3, { imdbVotes: 9000, rtCritic: 80 }); // has RT: out
    await movie(4, { isListed: false }); await rated(4, { imdbVotes: 9000 }); // not listed: out
    await movie(5); await rated(5, { imdbVotes: 9000, fetchedAt: new Date("2026-12-02T00:00:00Z") }); // fetched after the cutoff: out
    await movie(6, { adult: true }); await rated(6, { imdbVotes: 9000 }); // adult: out
    await movie(7); // never fetched: the normal queue's job
    await movie(8); await rated(8, { imdbVotes: null }); // no votes: last
    expect((await dueForRatings(db, 10, { rtRecovery: true })).map((r) => r.id)).toEqual([2, 1, 8]);
  });

  it("recovery stores the RT score that now comes back, leaves the queue, keeps what MDBList returns blank, and retries a blank one early", async () => {
    await movie(1); await rated(1, { imdbVotes: 900, imdbRating: 8, metacriticCount: 3 }); // MDBList has it now
    await movie(2); await rated(2, { imdbVotes: 800, metacriticCount: 40 }); // still blank, but critics reviewed it: 14 days
    await movie(3); await rated(3, { imdbVotes: 700 }); // still blank, old, few reviews: its normal 90 days
    answer((ids) => items(...ids.filter((id) => id === 1).map((id) => ({ id, ratings: [tomatoes(96, 203, "https://www.rottentomatoes.com/m/catch_me_if_you_can"), { source: "popcorn", score: 89, votes: 5000 }] }))));
    const out = await runRatings(db, far(), { rtRecovery: true });
    expect(out.fetched).toBe(3);
    expect(await get(1)).toMatchObject({ rtCritic: 96, rtCriticCount: 203, rtAudience: 89, rtUrl: "/m/catch_me_if_you_can", imdbRating: 8, imdbVotes: 900 });
    const days = async (id: number) => Math.round(((await get(id)).nextRefreshAt!.getTime() - (await get(id)).fetchedAt!.getTime()) / DAY);
    expect(await days(1)).toBe(90);
    expect(await days(2)).toBe(14);
    expect(await days(3)).toBe(90);
    // all three left the queue (resumable: nothing to reset), the call is counted in the shared and the recovery counters
    expect(await dueForRatings(db, 10, { rtRecovery: true })).toEqual([]);
    expect(await state("mdblist_usage")).toEqual({ date: today, count: 1 });
    expect(await state("mdblist_rt_recovery_usage")).toEqual({ date: today, count: 1 });
    expect(await state("mdblist_backfill_usage")).toBeUndefined();
  });

  it("recovery is resumable across runs and stops at its own daily allowance", async () => {
    for (let i = 1; i <= 250; i++) { await movie(i); await rated(i, { imdbVotes: 1000 - i }); }
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(50)] }))));
    await db.insert(syncState).values({ key: "mdblist_rt_recovery_usage", value: { date: today, count: SYNC_CONFIG.rtRecovery.movieDailyCap } });
    expect(await runRatings(db, far(), { rtRecovery: true })).toMatchObject({ fetched: 0, calls: 0 });
    expect(fetchBatch).not.toHaveBeenCalled();
    await db.update(syncState).set({ value: { date: today, count: SYNC_CONFIG.rtRecovery.movieDailyCap - 2 } }).where(eq(syncState.key, "mdblist_rt_recovery_usage"));
    expect((await runRatings(db, far(), { rtRecovery: true })).fetched).toBe(200); // two calls of 100, most voted first
    expect((await get(1)).rtCritic).toBe(50);
    expect((await get(201)).rtCritic).toBeNull();
    // next day: the rest
    await db.update(syncState).set({ value: { date: "2020-01-01", count: 300 } }).where(eq(syncState.key, "mdblist_rt_recovery_usage"));
    await db.update(syncState).set({ value: { date: "2020-01-01", count: 800 } }).where(eq(syncState.key, "mdblist_usage"));
    expect((await runRatings(db, far(), { rtRecovery: true })).fetched).toBe(50);
  });

  it("recovery never eats the TV job's share of the shared 950", async () => {
    await movie(1); await rated(1);
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(50)] }))));
    const cap = SYNC_CONFIG.mdblistDailyCap - SYNC_CONFIG.rtRecovery.tvReserve;
    await db.insert(syncState).values({ key: "mdblist_usage", value: { date: today, count: cap } });
    expect((await runRatings(db, far(), { rtRecovery: true })).fetched).toBe(0);
    expect(fetchBatch).not.toHaveBeenCalled();
    // the regular pass is not held back by the reserve
    await movie(2, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    expect((await runRatings(db, far())).fetched).toBe(1);
  });

  it("the page-view lookup also keeps stored values when MDBList answers blank", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    expect(await fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: async () => ({ ids: { tmdb: 1 }, ratings: [] }) })).toBe("fetched");
    expect(await get(1)).toMatchObject(full);
    expect(await fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: async () => null })).toBe("fetched");
    expect(await get(1)).toMatchObject(full);
  });
});

describe("shows: guard + recovery (PGlite, MDBList mocked)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-rtr-tv-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    fetchBatch.mockReset();
    await db.delete(showRatings);
    await db.delete(shows);
    await db.delete(syncState);
  });
  const day = (n: number) => addDays(todayUS(), n);
  const show = (id: number, o: Partial<typeof shows.$inferInsert> = {}) =>
    db.insert(shows).values({ tmdbId: id, name: `S${id}`, sortName: `s${id}`, isAvailable: true, isListed: true, firstAirDate: "2012-01-01", latestSeasonAirDate: day(-1500), lastAirDate: day(-1500), status: "Ended", ...o });
  const rated = (id: number, o: Partial<typeof showRatings.$inferInsert> = {}) =>
    db.insert(showRatings).values({ showId: id, fetchedAt: before, nextRefreshAt: new Date(Date.now() + 80 * DAY), ...o });
  const get = async (id: number) => (await db.select().from(showRatings).where(eq(showRatings.showId, id)))[0];
  const state = async (key: string) => (await db.select().from(syncState).where(eq(syncState.key, key)))[0]?.value as { date: string; count: number } | undefined;

  it("a blank refresh keeps the stored scores", async () => {
    await show(1, { latestSeasonAirDate: day(-5), status: "Returning Series" });
    await rated(1, { ...full, rtUrl: "/tv/x", nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [] }))));
    expect((await runShowRatings(db, far())).fetched).toBe(1);
    expect(await get(1)).toMatchObject({ ...full, rtUrl: "/tv/x" });
    expect((await get(1)).fetchedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it("recovery: queue order, RT stored, queue empties, counters; a blank one with critics' reviews retries in 14 days", async () => {
    await show(1); await rated(1, { imdbVotes: 100 });
    await show(2); await rated(2, { imdbVotes: 9000 });
    await show(3); await rated(3, { imdbVotes: 5000, metacriticCount: 25 });
    await show(4, { isListed: false }); await rated(4, { imdbVotes: 99999 });
    await show(5); await rated(5, { imdbVotes: 99999, rtCritic: 70 });
    await show(6, { adult: true }); await rated(6, { imdbVotes: 99999 });
    expect((await dueShowRatings(db, 10, new Date(), { rtRecovery: true })).map((r) => r.id)).toEqual([2, 3, 1]);
    answer((ids) => items(...ids.filter((id) => id === 2).map((id) => ({ id, ratings: [tomatoes(91, 40, "https://www.rottentomatoes.com/tv/a_show")] }))));
    expect((await runShowRatings(db, far(), { rtRecovery: true })).fetched).toBe(3);
    expect(await get(2)).toMatchObject({ rtCritic: 91, rtCriticCount: 40, rtUrl: "/tv/a_show" });
    const days = async (id: number) => Math.round(((await get(id)).nextRefreshAt!.getTime() - (await get(id)).fetchedAt!.getTime()) / DAY);
    expect(await days(2)).toBe(90);
    expect(await days(3)).toBe(14);
    expect(await days(1)).toBe(90);
    expect(await dueShowRatings(db, 10, new Date(), { rtRecovery: true })).toEqual([]);
    expect(await state("mdblist_tv_rt_recovery_usage")).toEqual({ date: today, count: 1 });
    expect(await state("mdblist_tv_usage")).toEqual({ date: today, count: 1 });
    expect(await state("mdblist_usage")).toEqual({ date: today, count: 1 });
  });

  it("the show recovery stops at its own daily allowance", async () => {
    await show(1); await rated(1);
    await db.insert(syncState).values({ key: "mdblist_tv_rt_recovery_usage", value: { date: today, count: SYNC_CONFIG.rtRecovery.tvDailyCap } });
    expect((await runShowRatings(db, far(), { rtRecovery: true })).fetched).toBe(0);
    expect(fetchBatch).not.toHaveBeenCalled();
  });

  it("the page-view lookup keeps stored values when MDBList answers blank", async () => {
    await show(1, { latestSeasonAirDate: day(-5), status: "Returning Series" });
    await rated(1, { ...full, rtUrl: "/tv/x", nextRefreshAt: new Date(Date.now() - 1000) });
    expect(await fetchShowRatingsOnDemand(db, 1, { reserve: async () => true, lookup: async () => ({ ids: { tmdb: 1 }, ratings: [] }) })).toBe("fetched");
    expect(await get(1)).toMatchObject({ ...full, rtUrl: "/tv/x" });
  });
});
