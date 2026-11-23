import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { bumpDailyCounter, detailsStale, ensureMovieBudgeted, NEW_MOVIES_DAILY_BUDGET, runOnce, fetchRatingsOnDemand, PAGEVIEW_DAILY_BUDGET, PAGEVIEW_SHARED_CEILING, ratingsWanted, reservePageViewCall } from "./ondemand";
import type { SyncDb } from "./run";

const { movies, ratings, syncState } = schema;

describe("on-demand movies and the MDBList page-view budget (PGlite)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-od-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    await db.delete(ratings);
    await db.delete(movies);
    await db.delete(syncState);
  });
  const state = async (key: string) => (await db.select().from(syncState).where(eq(syncState.key, key)))[0]?.value;

  it("counts per day, stops at the limit, and starts over the next day", async () => {
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await bumpDailyCounter(db, "k", 3, "2026-11-23"));
    expect(r).toEqual([true, true, true, false]);
    expect(await state("k")).toEqual({ date: "2026-11-23", count: 3 });
    expect(await bumpDailyCounter(db, "k", 3, "2026-11-24")).toBe(true);
    expect(await state("k")).toEqual({ date: "2026-11-24", count: 1 });
  });

  it("page views share the sync's mdblist_usage and keep their own daily budget", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await db.insert(syncState).values({ key: "mdblist_usage", value: { date: today, count: 300 } });
    expect(await reservePageViewCall(db, today)).toBe(true);
    expect(await state("mdblist_usage")).toEqual({ date: today, count: 301 });
    expect(await state("mdblist_pageviews")).toEqual({ date: today, count: 1 });
  });

  it("refuses once the day's shared total reaches the ceiling (the sync keeps the rest)", async () => {
    await db.insert(syncState).values({ key: "mdblist_usage", value: { date: "2026-11-23", count: PAGEVIEW_SHARED_CEILING } });
    expect(await reservePageViewCall(db, "2026-11-23")).toBe(false);
    expect(await state("mdblist_usage")).toEqual({ date: "2026-11-23", count: PAGEVIEW_SHARED_CEILING });
  });

  it("refuses once the page-view budget is spent", async () => {
    await db.insert(syncState).values({ key: "mdblist_pageviews", value: { date: "2026-11-23", count: PAGEVIEW_DAILY_BUDGET } });
    expect(await reservePageViewCall(db, "2026-11-23")).toBe(false);
    expect(await state("mdblist_usage")).toBeUndefined();
  });

  it("fetches ratings once, stores them, and doesn't call MDBList when over budget", async () => {
    await db.insert(movies).values({ tmdbId: 7, title: "X", sortTitle: "x", homeReleaseDate: "2026-11-01" });
    const lookup = vi.fn(async () => ({ ids: { tmdb: 7 }, ratings: [{ source: "tomatoes", score: 88, votes: 120 }, { source: "imdb", value: 7.4, score: 74, votes: 9000 }] }));
    expect(await fetchRatingsOnDemand(db, 7, { reserve: async () => false, lookup })).toBe("budget");
    expect(lookup).not.toHaveBeenCalled();
    expect(await fetchRatingsOnDemand(db, 7, { reserve: async () => true, lookup })).toBe("fetched");
    const [r] = await db.select().from(ratings).where(eq(ratings.movieId, 7));
    expect(r.rtCritic).toBe(88);
    expect(r.imdbRating).toBe(7.4);
    expect(r.nextRefreshAt).toBeTruthy();
  });

  it("stores an empty row when MDBList doesn't know the movie, and nothing when the call fails", async () => {
    await db.insert(movies).values([{ tmdbId: 8, title: "Y", sortTitle: "y" }, { tmdbId: 9, title: "Z", sortTitle: "z" }]);
    expect(await fetchRatingsOnDemand(db, 8, { reserve: async () => true, lookup: async () => null })).toBe("fetched");
    const [r] = await db.select().from(ratings).where(eq(ratings.movieId, 8));
    expect(r.rtCritic).toBeNull();
    expect(r.fetchedAt).toBeTruthy();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await fetchRatingsOnDemand(db, 9, { reserve: async () => true, lookup: async () => { throw new Error("boom"); } })).toBe("failed");
    err.mockRestore();
    expect(await db.select().from(ratings).where(eq(ratings.movieId, 9))).toHaveLength(0);
  });

  it("ensureMovieBudgeted only fetches when the movie is missing, remembers unknown ids, and obeys the daily cap", async () => {
    await db.insert(movies).values({ tmdbId: 1, title: "A", sortTitle: "a" });
    const fetchMovie = vi.fn(async (d: SyncDb, id: number) => {
      if (id === 2) await d.insert(movies).values({ tmdbId: 2, title: "B", sortTitle: "b" });
    });
    expect(await ensureMovieBudgeted(db, 1, fetchMovie)).toBe("ok");
    expect(fetchMovie).not.toHaveBeenCalled();
    expect(await ensureMovieBudgeted(db, 2, fetchMovie)).toBe("ok");
    expect(await ensureMovieBudgeted(db, 3, fetchMovie)).toBe("missing"); // TMDB doesn't know it
    expect(await ensureMovieBudgeted(db, 3, fetchMovie)).toBe("missing");
    expect(fetchMovie).toHaveBeenCalledTimes(2); // …and the second ask for 3 never reached TMDB
    const today = new Date().toISOString().slice(0, 10);
    await db.insert(syncState).values({ key: "ondemand_movies", value: { date: today, count: NEW_MOVIES_DAILY_BUDGET } }).onConflictDoUpdate({ target: syncState.key, set: { value: { date: today, count: NEW_MOVIES_DAILY_BUDGET } } });
    expect(await ensureMovieBudgeted(db, 4, fetchMovie)).toBe("budget");
    expect(fetchMovie).toHaveBeenCalledTimes(2);
  });

  it("runOnce runs one job per key at a time", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const job = vi.fn(() => gate);
    const first = runOnce("k", job);
    await runOnce("k", job); // already running: skipped
    expect(job).toHaveBeenCalledTimes(1);
    release();
    await first;
    await runOnce("k", async () => {});
    await runOnce("k", job);
    expect(job).toHaveBeenCalledTimes(2);
  });

  it("ratingsWanted: missing or due", () => {
    const now = new Date("2026-11-23T12:00:00Z");
    expect(ratingsWanted({ fetchedAt: null, nextRefreshAt: null }, now)).toBe(true);
    expect(ratingsWanted({ fetchedAt: now, nextRefreshAt: new Date("2026-11-22T00:00:00Z") }, now)).toBe(true);
    expect(ratingsWanted({ fetchedAt: now, nextRefreshAt: new Date("2026-12-01T00:00:00Z") }, now)).toBe(false);
  });

  it("detailsStale: only for movies the daily sync skips, and only after a day", () => {
    const now = new Date("2026-11-23T12:00:00Z");
    expect(detailsStale({ isAvailable: false, detailsFetchedAt: null }, now)).toBe(true);
    expect(detailsStale({ isAvailable: false, detailsFetchedAt: new Date("2026-11-22T00:00:00Z") }, now)).toBe(true);
    expect(detailsStale({ isAvailable: false, detailsFetchedAt: new Date("2026-11-23T08:00:00Z") }, now)).toBe(false);
    expect(detailsStale({ isAvailable: true, detailsFetchedAt: null }, now)).toBe(false);
  });
});
