import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { movies, ratings, syncState } from "../db/schema";
import tmdbMovie from "../lib/__fixtures__/tmdb-movie.json";
import { lastBackfillYear, minVotesForYear, runBackfillSync, toFetch, wantedCandidates, yearsTotal } from "./backfill";
import { SYNC_CONFIG } from "./config";
import { dueForRatings, relistAll, runRatings, syncMovie, type SyncDb } from "./run";

const far = () => Date.now() + 60_000;

describe("backfill rules (pure)", () => {
  it("covers 2000 up to the year before the new-release cutoff", () => {
    expect(lastBackfillYear()).toBe(2024);
    expect(yearsTotal()).toBe(25);
  });
  it("needs more TMDB votes for older years (notability per era)", () => {
    expect(minVotesForYear(2024)).toBe(50);
    expect(minVotesForYear(2020)).toBe(50);
    expect(minVotesForYear(2019)).toBe(100);
    expect(minVotesForYear(2000)).toBe(100);
  });
  it("drops candidates whose primary release is before the catalog floor (old films with a new Blu-ray)", () => {
    expect(wantedCandidates([{ id: 1, release_date: "1975-06-20" }, { id: 2, release_date: "1999-12-31" }, { id: 3, release_date: "2000-01-01" }, { id: 4, release_date: "2012-05-04" }, { id: 5 }])).toEqual([3, 4, 5]);
  });
  it("fetches unknown movies, and known ones only when the main sync doesn't keep them fresh", () => {
    const now = Date.parse("2026-11-23T12:00:00Z");
    const day = 86_400_000;
    const known = [
      { id: 1, isAvailable: true, detailsFetchedAt: new Date(now - 30 * day) }, // the main sync re-checks available ones by era
      { id: 2, isAvailable: false, detailsFetchedAt: new Date(now - 1 * day) }, // just looked: skip
      { id: 3, isAvailable: false, detailsFetchedAt: new Date(now - 10 * day) }, // stale and not available: look again (discover says it is now)
      { id: 4, isAvailable: false, detailsFetchedAt: null },
    ];
    expect(toFetch([1, 2, 3, 4, 5], known, now)).toEqual({ fetch: [3, 4, 5], skipped: 2 });
  });
});

describe("runBackfillSync (PGlite, TMDB mocked)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    process.env.TMDB_READ_TOKEN = "t";
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-bf-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    await db.delete(movies);
    await db.delete(syncState);
  });
  afterEach(() => vi.unstubAllGlobals());

  /** year → movies TMDB's discover returns for it (ids; primary release date). */
  function mockDiscover(byYear: Record<number, { id: number; release_date?: string }[]>, log: string[] = []) {
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      if (url.pathname === "/3/discover/movie") {
        const year = Number(url.searchParams.get("release_date.gte")!.slice(0, 4));
        log.push(`discover ${year} p${url.searchParams.get("page")} votes>=${url.searchParams.get("vote_count.gte")}`);
        return new Response(JSON.stringify({ page: 1, total_pages: 1, total_results: 0, results: (byYear[year] ?? []).map((m) => ({ title: "x", ...m })) }), { status: 200 });
      }
      return new Response("nope", { status: 404 });
    });
    return log;
  }
  const fakeSync = (calls: number[] = []) => async (d: SyncDb, id: number) => {
    calls.push(id);
    await d.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, firstUsReleaseDate: "2010-01-01" }).onConflictDoNothing();
  };

  it("walks the years newest first, with the era's vote bar, skipping what is already known", async () => {
    await db.insert(movies).values({ tmdbId: 2, title: "Known", sortTitle: "known", isAvailable: true, detailsFetchedAt: new Date() });
    const log = mockDiscover({ 2024: [{ id: 1, release_date: "2024-03-01" }, { id: 2, release_date: "2024-04-01" }], 2023: [{ id: 3, release_date: "1950-01-01" }, { id: 4, release_date: "2023-02-02" }] });
    const synced: number[] = [];
    const s = await runBackfillSync(db, fakeSync(synced), { deadline: far(), relistAll });
    expect(s).toMatchObject({ done: true, yearsDone: 25, yearsTotal: 25, fetched: 2, failed: 0 });
    expect(synced.sort()).toEqual([1, 4]); // 2 is known + available (the main sync owns it), 3 is a 1950 film
    expect(log[0]).toBe("discover 2024 p1 votes>=50");
    expect(log[1]).toBe("discover 2023 p1 votes>=50");
    expect(log).toContain("discover 2019 p1 votes>=100");
    expect(log.at(-1)).toBe("discover 2000 p1 votes>=100");
  });

  it("resumes where the deadline stopped it (cursor in sync_state), without repeating work", async () => {
    const log = mockDiscover({ 2024: [{ id: 1, release_date: "2024-01-01" }, { id: 2, release_date: "2024-01-02" }], 2000: [{ id: 9, release_date: "2000-05-05" }] });
    const synced: number[] = [];
    const none = await runBackfillSync(db, fakeSync(synced), { deadline: 0, relistAll });
    expect(none).toMatchObject({ done: false, year: 2024, fetched: 0 });
    // Part way: one chunk of details, then out of time (the deadline passes while fetching).
    let n = 0;
    const slow = async (d: SyncDb, id: number) => {
      synced.push(id);
      await d.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}` }).onConflictDoNothing();
      n++;
    };
    const deadline = Date.now() + 60_000;
    const partial = await runBackfillSync(db, slow, { deadline: Date.now() + 1, relistAll }); // collects, then runs out of time
    expect(partial.done).toBe(false);
    const rest = await runBackfillSync(db, slow, { deadline, relistAll });
    expect(rest).toMatchObject({ done: true, yearsDone: 25 });
    expect(synced.sort((a, b) => a - b)).toEqual([1, 2, 9]);
    expect(n).toBe(3);
    // Each year was collected once (no repeated discover for the finished ones).
    expect(log.filter((l) => l.startsWith("discover 2024")).length).toBeLessThanOrEqual(2);
  });

  it("rests when finished, and scans again only after the re-scan interval", async () => {
    const log = mockDiscover({});
    await runBackfillSync(db, fakeSync(), { deadline: far(), relistAll });
    const calls = log.length;
    const again = await runBackfillSync(db, fakeSync(), { deadline: far(), relistAll });
    expect(again.done).toBe(true);
    expect(log.length).toBe(calls); // nothing fetched
    // Pretend the last scan ended long ago.
    const [row] = await db.select().from(syncState).where(eq(syncState.key, "backfill"));
    const st = row.value as { finishedAt: string };
    await db.update(syncState).set({ value: { ...st, finishedAt: new Date(Date.now() - (SYNC_CONFIG.backfill.rescanEveryDays + 1) * 86_400_000).toISOString() } }).where(eq(syncState.key, "backfill"));
    await runBackfillSync(db, fakeSync(), { deadline: far(), relistAll });
    expect(log.length).toBe(calls * 2);
  });

  it("re-lists the movies we already had, once", async () => {
    let relisted = 0;
    mockDiscover({});
    await runBackfillSync(db, fakeSync(), { deadline: far(), relistAll: async () => (relisted++, 0) });
    await runBackfillSync(db, fakeSync(), { deadline: far(), relistAll: async () => (relisted++, 0), force: true });
    expect(relisted).toBe(1);
  });

  it("a failing movie is counted and doesn't stop the rest", async () => {
    mockDiscover({ 2024: [{ id: 1, release_date: "2024-01-01" }, { id: 2, release_date: "2024-01-02" }] });
    const sync = async (d: SyncDb, id: number) => {
      if (id === 1) throw new Error("boom");
      await fakeSync()(d, id);
    };
    const s = await runBackfillSync(db, sync, { deadline: far(), relistAll });
    expect(s).toMatchObject({ done: true, fetched: 1, failed: 1 });
  });
});

describe("a backfilled old film (real syncMovie, TMDB mocked)", () => {
  let db: SyncDb;
  beforeAll(async () => {
    process.env.TMDB_READ_TOKEN = "t";
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-bf2-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
    await db.insert(syncState).values({ key: "tracking_started", value: "2026-11-01" }); // tracking began earlier than today
  });
  afterEach(() => vi.unstubAllGlobals());

  const oldFilm = (over: Record<string, unknown> = {}) => ({
    ...tmdbMovie,
    id: 2001,
    title: "Old Film",
    vote_count: 400,
    release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2008-06-13T00:00:00.000Z" }] }] },
    ...over,
  });
  const serve = (m: unknown) =>
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      if (url.pathname.startsWith("/3/movie/")) return new Response(JSON.stringify(m), { status: 200 });
      return new Response("nope", { status: 404 });
    });

  it("is listed with its real (old) home date, never 'new at home', even though we first saw it just now", async () => {
    serve(oldFilm());
    await syncMovie(db, 2001);
    const [m] = await db.select().from(movies).where(eq(movies.tmdbId, 2001));
    expect(m.firstSeenAvailable).not.toBeNull(); // first seen today…
    expect(m.firstSeenAvailable! > "2026-11-01").toBe(true); // …after tracking started (the old rule would have trusted this)
    expect(m).toMatchObject({ isListed: true, firstUsReleaseDate: "2008-06-13", homeReleaseDate: "2008-06-13", usTheatricalDate: "2008-06-13" });
  });

  it("an old film's later digital / physical dates give its home date, never today", async () => {
    serve(
      oldFilm({
        id: 2002,
        release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2008-06-13T00:00:00.000Z" }, { type: 5, release_date: "2008-11-04T00:00:00.000Z" }, { type: 4, release_date: "2012-01-10T00:00:00.000Z" }] }] },
      }),
    );
    await syncMovie(db, 2002);
    const [m] = await db.select().from(movies).where(eq(movies.tmdbId, 2002));
    expect(m.homeReleaseDate).toBe("2008-11-04");
    expect(m.isListed).toBe(true);
  });

  it("an obscure old film (under the era's vote bar) is stored but not listed; a new film needs far fewer votes", async () => {
    serve(oldFilm({ id: 2003, vote_count: 60 }));
    await syncMovie(db, 2003);
    const [old] = await db.select().from(movies).where(eq(movies.tmdbId, 2003));
    expect(old.isListed).toBe(false);
    serve(oldFilm({ id: 2004, vote_count: 12, release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2026-02-06T00:00:00.000Z" }] }] } }));
    await syncMovie(db, 2004);
    const [recent] = await db.select().from(movies).where(eq(movies.tmdbId, 2004));
    expect(recent.isListed).toBe(true);
  });

  it("films from before 2000 stay out; old films get no Coming soon dates (those stay about new releases)", async () => {
    const future = new Date(Date.now() + 40 * 86_400_000).toISOString();
    serve(oldFilm({ id: 2005, release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "1994-06-13T00:00:00.000Z" }, { type: 4, release_date: future }] }] } }));
    await syncMovie(db, 2005);
    const [ninety] = await db.select().from(movies).where(eq(movies.tmdbId, 2005));
    expect(ninety).toMatchObject({ isListed: false, upcomingHomeDate: null, upcomingTheatricalDate: null });
    serve(oldFilm({ id: 2006, vote_count: 5000, popularity: 80, poster_path: "/p.jpg", release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ type: 3, release_date: "2008-06-13T00:00:00.000Z" }, { type: 4, release_date: future, note: "Netflix" }] }] }, "watch/providers": { results: { US: { buy: [{ provider_id: 2, provider_name: "Apple TV" }] } } } }));
    await syncMovie(db, 2006);
    const [oldWithDeal] = await db.select().from(movies).where(eq(movies.tmdbId, 2006));
    expect(oldWithDeal).toMatchObject({ upcomingHomeDate: null, upcomingTheatricalDate: null });
  });
});

describe("ratings for the back catalog", () => {
  let db: SyncDb;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-bf3-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
  });
  beforeEach(async () => {
    await db.delete(movies);
    await db.delete(syncState);
  });

  const row = (id: number, o: Partial<typeof movies.$inferInsert>) =>
    db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, isAvailable: true, isListed: true, ...o });

  it("new releases and the back catalog are separate queues; the catalog goes most-voted first, unlisted ones never", async () => {
    await row(1, { firstUsReleaseDate: "2026-02-01", homeReleaseDate: "2026-03-01" }); // new
    await row(2, { firstUsReleaseDate: "2010-02-01", homeReleaseDate: "2010-06-01", tmdbVoteCount: 500 });
    await row(3, { firstUsReleaseDate: "2005-02-01", homeReleaseDate: "2005-06-01", tmdbVoteCount: 9000 });
    await row(4, { firstUsReleaseDate: "2011-02-01", isListed: false, tmdbVoteCount: 99999 }); // not listed: no MDBList call
    await row(5, { firstUsReleaseDate: "2012-02-01", isAvailable: false, tmdbVoteCount: 99999 });
    expect((await dueForRatings(db, 10)).map((r) => r.id)).toEqual([1]);
    expect((await dueForRatings(db, 10, { backfillOnly: true })).map((r) => r.id)).toEqual([3, 2]);
  });

  it("scores of an older film refresh monthly, then every 90 days after five years", async () => {
    const { refreshIntervalDays } = await import("./logic");
    const now = new Date("2026-11-23T00:00:00Z");
    expect(refreshIntervalDays("2026-11-20", now)).toBe(2);
    expect(refreshIntervalDays("2026-10-01", now)).toBe(7);
    expect(refreshIntervalDays("2024-05-01", now)).toBe(30);
    expect(refreshIntervalDays("2018-05-01", now)).toBe(90);
  });

  it("the back catalog stops at its own daily allowance, the new releases don't wait for it", async () => {
    process.env.MDBLIST_API_KEY = "k";
    const calls: number[] = [];
    vi.stubGlobal("fetch", async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname !== "api.mdblist.com") return new Response("nope", { status: 404 });
      const ids = (JSON.parse(String(init?.body)) as { ids: number[] }).ids;
      calls.push(ids.length);
      return new Response(JSON.stringify(ids.map((id) => ({ ids: { tmdb: id }, ratings: [] }))), { status: 200 });
    });
    for (let i = 0; i < 250; i++) await row(1000 + i, { firstUsReleaseDate: "2012-01-01", homeReleaseDate: "2012-06-01", tmdbVoteCount: 1000 + i });
    const today = new Date().toISOString().slice(0, 10);
    // Allowance already used up today: nothing is fetched for the catalog…
    await db.insert(syncState).values({ key: "mdblist_backfill_usage", value: { date: today, count: SYNC_CONFIG.backfill.mdblistDailyCap } });
    const blocked = await runRatings(db, far(), { backfillOnly: true });
    expect(blocked).toMatchObject({ fetched: 0, calls: 0 });
    // …a new release is still rated by the normal pass.
    await row(1, { firstUsReleaseDate: "2026-02-01", homeReleaseDate: "2026-03-01" });
    const normal = await runRatings(db, far());
    expect(normal.fetched).toBe(1);
    // With allowance left, the catalog is rated in batches of 100 and the usage is counted.
    await db.update(syncState).set({ value: { date: today, count: 0 } }).where(eq(syncState.key, "mdblist_backfill_usage"));
    const rated = await runRatings(db, far(), { backfillOnly: true });
    expect(rated.fetched).toBe(250);
    expect(calls.filter((n) => n === 100).length).toBe(2);
    const [u] = await db.select().from(syncState).where(eq(syncState.key, "mdblist_backfill_usage"));
    expect((u.value as { count: number }).count).toBe(3);
    const [r] = await db.select().from(ratings).where(eq(ratings.movieId, 1000));
    expect(r.nextRefreshAt!.getTime() - Date.now()).toBeGreaterThan(25 * 86_400_000); // a 2012 film: monthly or slower
    vi.unstubAllGlobals();
  });
});

describe("relistAll", () => {
  it("lists old movies that now qualify and delists the ones that don't", async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-bf4-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    const db = d as unknown as SyncDb;
    await db.insert(movies).values([
      { tmdbId: 1, title: "A", sortTitle: "a", isAvailable: true, usTheatricalDate: "2009-05-01", tmdbVoteCount: 300, runtime: 100, isListed: false },
      { tmdbId: 2, title: "B", sortTitle: "b", isAvailable: true, usTheatricalDate: "2009-05-01", tmdbVoteCount: 20, runtime: 100, isListed: true },
      { tmdbId: 3, title: "C", sortTitle: "c", isAvailable: true, usTheatricalDate: "1997-05-01", tmdbVoteCount: 5000, runtime: 100, isListed: true },
    ]);
    await relistAll(db);
    const rows = await db.select().from(movies).orderBy(movies.tmdbId);
    expect(rows.map((r) => [r.isListed, r.firstUsReleaseDate])).toEqual([[true, "2009-05-01"], [false, "2009-05-01"], [false, "1997-05-01"]]);
  });
});
