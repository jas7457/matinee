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
const answer = (fn: (ids: number[]) => ReturnType<typeof items> | Promise<ReturnType<typeof items>>) =>
  fetchBatch.mockImplementation(async (ids) => {
    mdb.mdbState.requests++;
    return fn(ids);
  });
const tomatoes = (score: number, votes = 100, url?: string) => ({ source: "tomatoes", value: score, score, votes, url });

describe("mergeRatings (pure, per source group)", () => {
  const merge = (old: Partial<ParsedRatings> | null | undefined, fresh: ParsedRatings, runs?: mdb.BlankRuns | null, now = NOW) => mdb.mergeRatings(old, fresh, runs, now);
  it("a blank group keeps the stored group as a whole; the other groups take the fresh answer", () => {
    const fresh = { ...blank(), imdbRating: 8.3, imdbVotes: 910000 };
    expect(merge(full, fresh).ratings).toEqual({ ...full, imdbRating: 8.3, imdbVotes: 910000 });
    expect(merge(full, blank()).ratings).toEqual(full); // a fully blank answer keeps everything (first blank)
  });
  it("a fresh score takes its whole group, a null count and URL included (no stale count next to a new score)", () => {
    const m = merge(full, { ...blank(), rtCritic: 90, rtCriticCount: null, rtUrl: null }).ratings;
    expect(m).toMatchObject({ rtCritic: 90, rtCriticCount: null, rtUrl: null, rtAudience: 89, rtAudienceCount: 5000 });
    // every group: score present, count null
    const cases: [keyof ParsedRatings, keyof ParsedRatings][] = [
      ["rtAudience", "rtAudienceCount"], ["imdbRating", "imdbVotes"], ["metacritic", "metacriticCount"], ["letterboxd", "letterboxdVotes"], ["tmdbScore", "tmdbVotes"],
    ];
    for (const [score, count] of cases) {
      const r = merge(full, { ...blank(), [score]: 1 }).ratings;
      expect(r[score], String(score)).toBe(1);
      expect(r[count], String(count)).toBeNull();
    }
  });
  it("a count without a score is not a group: the stored group stays whole", () => {
    expect(merge(full, { ...blank(), rtCriticCount: 7 }).ratings).toMatchObject({ rtCritic: 96, rtCriticCount: 203 });
  });
  it("nothing stored: the fresh values; a stored 0 is a value; a stored URL survives a score-less answer", () => {
    expect(merge(null, blank()).ratings).toEqual(blank());
    expect(merge(undefined, { ...blank(), rtCritic: 1 }).ratings.rtCritic).toBe(1);
    expect(merge({ ...full, rtCritic: 0 }, blank()).ratings.rtCritic).toBe(0);
    expect(merge({ rtUrl: "/m/x" }, blank()).ratings.rtUrl).toBe("/m/x");
  });
  it("counts blank runs per group; a fresh score ends the run", () => {
    const r1 = merge(full, { ...blank(), imdbRating: 8, imdbVotes: 1 });
    expect(r1.blankRuns.imdb).toBeUndefined();
    expect(r1.blankRuns.rt).toEqual({ n: 1, since: "2026-12-05" });
    const r2 = merge(r1.ratings, blank(), r1.blankRuns, new Date("2026-12-19T00:00:00Z"));
    expect(r2.blankRuns.rt).toEqual({ n: 2, since: "2026-12-05" });
  });
  it("a blank is accepted after 3 fetches in a row, or after more than 60 days", () => {
    const three = merge(full, blank(), { rt: { n: 2, since: "2026-12-01" } });
    expect(three.ratings).toMatchObject({ rtCritic: null, rtCriticCount: null, rtUrl: null, rtAudience: 89, imdbRating: 8.1 }); // the third blank clears the RT group only
    expect(merge(full, blank(), { rt: { n: 1, since: "2026-12-01" } }).ratings.rtCritic).toBe(96); // two: still kept
    expect(merge(full, blank(), { rt: { n: 1, since: "2026-10-05" } }).ratings.rtCritic).toBeNull(); // 61 days since the first
    expect(merge(full, blank(), { rt: { n: 1, since: "2026-10-06" } }).ratings.rtCritic).toBe(96); // 60 days: not yet
    // groups are independent
    const mixed = merge(full, { ...blank(), imdbRating: 7, imdbVotes: 5 }, { rt: { n: 2, since: "2026-12-01" }, imdb: { n: 2, since: "2026-12-01" } });
    expect(mixed.ratings).toMatchObject({ rtCritic: null, imdbRating: 7, rtAudience: 89 });
  });
  it("known bad RT data (Zootopia): the RT groups are dropped and the right page is linked", () => {
    const bad = mdb.withoutBadRt("movie", 269149, { ...full, rtUrl: "/m/zootopia_3" });
    expect(bad).toMatchObject({ rtCritic: null, rtCriticCount: null, rtAudience: null, rtAudienceCount: null, rtUrl: "/m/zootopia", imdbRating: 8.1 });
    expect(mdb.withoutBadRt("movie", 1, full)).toBe(full);
  });
});

describe("short retry for a blank Tomatometer (pure)", () => {
  it("listed recent releases and titles with ≥ 10 Metacritic reviews retry (14, 28, 56 days, then the tier); others keep their tier", () => {
    const r = (rtCritic: number | null, metacriticCount: number | null, rtBlankRuns = 1, listed = true) => ({ rtCritic, metacriticCount, listed, rtBlankRuns });
    expect(rtBlankRetryDays(r(null, null), "2025-06-01", NOW)).toBe(14); // released < 2 years ago
    expect(rtBlankRetryDays(r(null, 12), "2010-06-01", NOW)).toBe(14); // old but critics reviewed it
    expect(rtBlankRetryDays(r(null, 9), "2010-06-01", NOW)).toBeNull();
    expect(rtBlankRetryDays(r(null, null), "2024-01-01", NOW)).toBeNull(); // older than 2 years
    expect(rtBlankRetryDays(r(null, null), "2027-01-01", NOW)).toBeNull(); // not out yet
    expect(rtBlankRetryDays(r(88, 50), "2026-01-01", NOW)).toBeNull(); // has a score
    expect(rtBlankRetryDays(r(null, null), null, NOW)).toBeNull();
    // only listed titles
    expect(rtBlankRetryDays(r(null, 50, 1, false), "2025-06-01", NOW)).toBeNull();
    // back-off with every blank answer in a row
    expect([1, 2, 3, 4, 5].map((n) => rtBlankRetryDays(r(null, 50, n), "2025-06-01", NOW))).toEqual([14, 28, 56, null, null]);
    expect(rtBlankRetryDays(r(null, 50, 0), "2025-06-01", NOW)).toBe(14);
    // movies
    const days = (d: Date) => Math.round((d.getTime() - NOW.getTime()) / DAY);
    const st = (rtCritic: number | null, metacriticCount: number | null, rtBlankRuns = 1, listed = true) => ({ rtCritic, metacriticCount, listed, rtBlankRuns });
    expect(days(nextRefreshAt("2010-06-01", NOW))).toBe(90);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, st(null, 30)))).toBe(14);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, st(null, 30, 2)))).toBe(28);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, st(null, 30, 3)))).toBe(56);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, st(null, 30, 4)))).toBe(90);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, st(null, 30, 1, false)))).toBe(90);
    expect(days(nextRefreshAt("2010-06-01", NOW, SYNC_CONFIG, false, false, st(80, 30)))).toBe(90);
    expect(days(nextRefreshAt("2026-12-01", NOW, SYNC_CONFIG, false, false, st(null, null, 3)))).toBe(2); // never longer than its tier
    // shows
    const show = { status: "Ended", latestSeasonAirDate: "2012-01-01", lastAirDate: "2012-01-01", nextSeasonAirDate: null, nextEpisodeAirDate: null };
    expect(days(nextShowRefreshAt(show, NOW))).toBe(90);
    expect(days(nextShowRefreshAt(show, NOW, SYNC_CONFIG, st(null, 11)))).toBe(14);
    expect(days(nextShowRefreshAt(show, NOW, SYNC_CONFIG, st(null, 11, 3)))).toBe(56);
    expect(days(nextShowRefreshAt(show, NOW, SYNC_CONFIG, st(null, 11, 1, false)))).toBe(90);
    expect(days(nextShowRefreshAt({ ...show, lastAirDate: "2025-09-01", latestSeasonAirDate: "2025-09-01" }, NOW, SYNC_CONFIG, st(null, null)))).toBe(14);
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
    // the RT group is the fresh one as a whole (this answer had no URL), the groups it lacks are kept
    expect(await get(1)).toMatchObject({ ...full, imdbRating: 8.4, imdbVotes: 950000, rtCritic: 97, rtCriticCount: 210, rtUrl: null });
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
    await movie(1); await rated(1, { imdbVotes: 900, imdbRating: 8, metacritic: 50, metacriticCount: 3 }); // MDBList has it now
    await movie(2); await rated(2, { imdbVotes: 800, metacritic: 70, metacriticCount: 40 }); // still blank, but critics reviewed it: 14 days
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

  it("no movie pass eats the TV job's share of the shared 950 (what TV hasn't spent of its 250 stays reserved)", async () => {
    await movie(1); await rated(1);
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(50)] }))));
    const cap = SYNC_CONFIG.mdblistDailyCap - SYNC_CONFIG.tv.mdblist.dailyCap;
    await db.insert(syncState).values({ key: "mdblist_usage", value: { date: today, count: cap } });
    expect((await runRatings(db, far(), { rtRecovery: true })).fetched).toBe(0);
    await movie(2, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    expect((await runRatings(db, far())).fetched).toBe(0); // the regular pass stops there too
    expect(fetchBatch).not.toHaveBeenCalled();
    // TV already spent 100 of its 250: 100 more calls are free for the movies
    await db.insert(syncState).values({ key: "mdblist_tv_usage", value: { date: today, count: 100 } });
    expect((await runRatings(db, far())).fetched).toBe(1);
  });

  it("usage is added atomically: calls other writers counted meanwhile are not overwritten, and the cap checks the DB's total", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await db.insert(syncState).values({ key: "mdblist_usage", value: { date: today, count: 10 } });
    answer(async (ids) => {
      // a page view bumps the shared counter while the batch is in flight
      await db.update(syncState).set({ value: { date: today, count: 15 } }).where(eq(syncState.key, "mdblist_usage"));
      return items(...ids.map((id) => ({ id, ratings: [tomatoes(50)] })));
    });
    await runRatings(db, far());
    expect(await state("mdblist_usage")).toEqual({ date: today, count: 16 }); // 15 + this run's 1, not 10 + 1
    // another writer already pushed the total to the cap: nothing is fetched
    fetchBatch.mockClear();
    await movie(2, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await db.update(syncState).set({ value: { date: today, count: SYNC_CONFIG.mdblistDailyCap - SYNC_CONFIG.tv.mdblist.dailyCap } }).where(eq(syncState.key, "mdblist_usage"));
    expect((await runRatings(db, far())).fetched).toBe(0);
  });

  it("a blank clears a stored score only when it lasts: 3 fetches in a row, or more than 60 days", async () => {
    const recent = { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" };
    await movie(1, recent); await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    await movie(2, recent); await rated(2, { ...full, blankRuns: { rt: { n: 1, since: new Date(Date.now() - 61 * DAY).toISOString().slice(0, 10) } }, nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [] }))));
    const due = async () => {
      await db.update(ratings).set({ nextRefreshAt: new Date(Date.now() - 1000) });
      await db.update(movies).set({ isListed: true, ...recent }); // the relist after a fetch drops dates these bare test rows don't have
    };
    await runRatings(db, far());
    expect(await get(1)).toMatchObject({ rtCritic: 96, rtUrl: full.rtUrl, imdbRating: 8.1 }); // first blank: kept
    expect((await get(1)).blankRuns).toMatchObject({ rt: { n: 1 }, imdb: { n: 1 } });
    expect(await get(2)).toMatchObject({ rtCritic: null, rtCriticCount: null, rtUrl: null, rtAudience: 89, imdbRating: 8.1 }); // 61 days: that group is cleared
    await due(); await runRatings(db, far());
    expect((await get(1)).rtCritic).toBe(96); // second: kept
    await due(); await runRatings(db, far());
    expect(await get(1)).toMatchObject({ rtCritic: null, rtCriticCount: null, rtUrl: null, rtAudience: null, imdbRating: null, imdbVotes: null }); // third: accepted
    expect((await get(1)).blankRuns!.rt!.n).toBe(3);
    // a score in between ends the run
    await db.update(ratings).set({ ...full, blankRuns: { rt: { n: 2, since: today } }, nextRefreshAt: new Date(Date.now() - 1000) }).where(eq(ratings.movieId, 1));
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(70, 11)] }))));
    await due();
    await runRatings(db, far());
    expect((await get(1)).blankRuns!.rt).toBeUndefined();
    expect(await get(1)).toMatchObject({ rtCritic: 70, rtCriticCount: 11, rtAudience: 89 });
  });

  it("a score without its count replaces the whole group (no stale count next to a new score)", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [{ source: "imdb", value: 7.7, score: 77 }, { source: "tomatoes", score: 91 }] }))));
    await runRatings(db, far());
    expect(await get(1)).toMatchObject({ imdbRating: 7.7, imdbVotes: null, rtCritic: 91, rtCriticCount: null, rtUrl: null, rtAudience: 89, rtAudienceCount: 5000, metacritic: 75, metacriticCount: 40 });
  });

  it("the Tomatometer retry backs off 14 → 28 → 56 days, then the normal tier", async () => {
    await movie(1); await rated(1, { imdbRating: 8, imdbVotes: 50000, metacritic: 70, metacriticCount: 30 }); // IMDb votes keep it listed
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [{ source: "metacritic", score: 70, votes: 30 }, { source: "imdb", value: 8, score: 80, votes: 50000 }] }))));
    const days = async () => Math.round(((await get(1)).nextRefreshAt!.getTime() - (await get(1)).fetchedAt!.getTime()) / DAY);
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      await db.update(ratings).set({ fetchedAt: before }); // back in the recovery queue
      await db.update(movies).set({ isListed: true, homeReleaseDate: "2010-06-01" }); // these bare test rows have no release dates, so the relist after a fetch would unlist them
      await runRatings(db, far(), { rtRecovery: true, force: true });
      seen.push(await days());
    }
    expect(seen).toEqual([14, 28, 56, 90, 90]);
  });

  it("Zootopia: MDBList's RT data belongs to Zootopia 3, so the RT groups stay blank and the link goes to the right page", async () => {
    await movie(269149, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(269149, { rtCritic: 70, rtCriticCount: 50, rtAudience: 80, rtAudienceCount: 900, rtUrl: "/m/zootopia_3", imdbRating: 8, imdbVotes: 600000, nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(70, 50, "https://www.rottentomatoes.com/m/zootopia_3"), { source: "popcorn", score: 80, votes: 900 }, { source: "imdb", value: 8.1, score: 81, votes: 610000 }] }))));
    await runRatings(db, far());
    expect(await get(269149)).toMatchObject({ rtCritic: null, rtCriticCount: null, rtAudience: null, rtAudienceCount: null, rtUrl: "/m/zootopia", imdbRating: 8.1, imdbVotes: 610000 });
  });

  it("a recovery queue seen empty is flagged done and later syncs skip it without a query; the script can force it", async () => {
    await movie(1); await rated(1);
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(50)] }))));
    expect((await runRatings(db, far(), { rtRecovery: true })).fetched).toBe(1);
    expect(await state("rt_recovery_done")).toBeDefined();
    // a new member would be ignored now (it can't happen in practice: a fetch moves fetched_at past the cutoff) ...
    await movie(2); await rated(2);
    fetchBatch.mockClear();
    expect(await runRatings(db, far(), { rtRecovery: true })).toEqual({ fetched: 0, calls: 0, moreDue: false });
    expect(fetchBatch).not.toHaveBeenCalled();
    // ... unless forced
    expect((await runRatings(db, far(), { rtRecovery: true, force: true })).fetched).toBe(1);
  });

  it("the page-view lookup also keeps stored values when MDBList answers blank", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    expect(await fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: async () => ({ ids: { tmdb: 1 }, ratings: [] }) })).toBe("fetched");
    expect(await get(1)).toMatchObject(full);
    expect(await fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: async () => null })).toBe("fetched");
    expect(await get(1)).toMatchObject(full);
  });

  it("page-view lookups and the sync merge into the same row without losing each other's groups, and count blanks too", async () => {
    await movie(1, { homeReleaseDate: "2026-12-01", firstUsReleaseDate: "2026-12-01" });
    await rated(1, { ...full, nextRefreshAt: new Date(Date.now() - 1000) });
    const lookup = (r: { source: string; value?: number; score?: number; votes?: number }[]) => async () => ({ ids: { tmdb: 1 }, ratings: r });
    await Promise.all([
      fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: lookup([{ source: "imdb", value: 9, score: 90, votes: 1 }]) }),
      fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: lookup([tomatoes(50, 9)]) }),
    ]);
    expect(await get(1)).toMatchObject({ rtCritic: expect.any(Number), imdbRating: expect.any(Number), rtAudience: 89, metacritic: 75 });
    // a lasting blank is accepted through the page-view path as well
    await db.update(ratings).set({ ...full, blankRuns: { rt: { n: 2, since: "2026-12-01" } } }).where(eq(ratings.movieId, 1));
    await fetchRatingsOnDemand(db, 1, { reserve: async () => true, lookup: async () => null });
    expect(await get(1)).toMatchObject({ rtCritic: null, rtCriticCount: null, rtUrl: null, rtAudience: 89 });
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
    await show(3); await rated(3, { imdbVotes: 5000, metacritic: 70, metacriticCount: 25 });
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

  it("a blank clears a stored show score only when it lasts; the retry backs off; the recovery is flagged done once its queue is empty", async () => {
    await show(1, { latestSeasonAirDate: day(-5), status: "Returning Series" });
    await rated(1, { ...full, rtUrl: "/tv/x", nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [] }))));
    const days = async () => Math.round(((await get(1)).nextRefreshAt!.getTime() - (await get(1)).fetchedAt!.getTime()) / DAY);
    for (const [i, kept] of [true, true, false].entries()) {
      await db.update(showRatings).set({ nextRefreshAt: new Date(Date.now() - 1000) });
      await db.update(shows).set({ isListed: true });
      await runShowRatings(db, far());
      expect((await get(1)).rtCritic === 96, `fetch ${i + 1}`).toBe(kept);
    }
    expect(await get(1)).toMatchObject({ rtCritic: null, rtCriticCount: null, rtUrl: null, imdbRating: null });
    // an ended show of this kind is at its normal tier by now? (latest season 5 days ago: tier 2 days, never longer)
    expect(await days()).toBe(2);
    // recovery flag
    await show(2); await rated(2);
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [tomatoes(60)] }))));
    expect((await runShowRatings(db, far(), { rtRecovery: true })).fetched).toBe(1);
    expect(await state("rt_recovery_tv_done")).toBeDefined();
    await show(3); await rated(3);
    fetchBatch.mockClear();
    expect(await runShowRatings(db, far(), { rtRecovery: true })).toEqual({ fetched: 0, calls: 0, moreDue: false });
    expect(fetchBatch).not.toHaveBeenCalled();
    expect((await runShowRatings(db, far(), { rtRecovery: true, force: true })).fetched).toBe(1);
  });

  it("show retry: blank Tomatometer on an old listed show with critics' reviews goes 14 → 28 → 56 → 90 days", async () => {
    await show(1); await rated(1, { imdbRating: 8, imdbVotes: 50000, metacritic: 70, metacriticCount: 30, nextRefreshAt: new Date(Date.now() - 1000) });
    answer((ids) => items(...ids.map((id) => ({ id, ratings: [{ source: "metacritic", score: 70, votes: 30 }, { source: "imdb", value: 8, score: 80, votes: 50000 }] }))));
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      await db.update(showRatings).set({ nextRefreshAt: new Date(Date.now() - 1000) });
      await db.update(shows).set({ isListed: true });
      await runShowRatings(db, far());
      seen.push(Math.round(((await get(1)).nextRefreshAt!.getTime() - (await get(1)).fetchedAt!.getTime()) / DAY));
    }
    expect(seen).toEqual([14, 28, 56, 90]);
  });
});
