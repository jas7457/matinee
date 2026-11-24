import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import * as schema from "../db/schema";
import { SYNC_CONFIG } from "./config";
import { backlogByYear, dailyAllowance, daysUntilReset, effectiveQuota, LinksBudget, pickSweepYear, runLinksSync, sweepShouldStop } from "./links";
import type { SyncDb } from "./run";

const opts = { reserve: 50, cap: 150 };
const at = (iso: string) => new Date(iso);

describe("budget math", () => {
  it("counts whole days until the reset (at least 1)", () => {
    expect(daysUntilReset("2026-12-01T00:00:00Z", at("2026-11-23T05:09:00Z"))).toBe(8);
    expect(daysUntilReset("2026-12-01T00:00:00Z", at("2026-11-30T23:00:00Z"))).toBe(1);
    expect(daysUntilReset("2026-12-01T00:00:00Z", at("2026-12-02T00:00:00Z"))).toBe(1);
  });
  it("spreads what's left (minus the reserve) over the days until reset", () => {
    // (1000 - 3 - 50) / 8 = 118
    expect(dailyAllowance({ granted: 1000, used: 3, reset: "2026-12-01T00:00:00Z" }, at("2026-11-23T05:09:00Z"), opts)).toBe(118);
    // (1000 - 400 - 50) / 8 = 68
    expect(dailyAllowance({ granted: 1000, used: 400, reset: "2026-12-01T00:00:00Z" }, at("2026-11-23T05:09:00Z"), opts)).toBe(68);
  });
  it("is capped, and never negative", () => {
    expect(dailyAllowance({ granted: 1000, used: 0, reset: "2026-12-01T00:00:00Z" }, at("2026-11-30T12:00:00Z"), opts)).toBe(150);
    expect(dailyAllowance({ granted: 1000, used: 960, reset: "2026-12-01T00:00:00Z" }, at("2026-11-23T00:00:00Z"), opts)).toBe(0);
    expect(dailyAllowance({ granted: 1000, used: 1000, reset: "2026-12-01T00:00:00Z" }, at("2026-11-23T00:00:00Z"), opts)).toBe(0);
  });
  it("front-loads the month's quota while there is a backlog, keeping a steady daily amount for the rest", () => {
    const q = { granted: 1000, used: 413, reset: "2026-12-01T00:00:00Z" };
    const now = at("2026-11-24T01:00:00Z");
    // 7 days left: even spread = (1000-413-50)/7 = 76; backlog: 537 - 10*6 = 477, capped at 150
    expect(dailyAllowance(q, now, { ...opts, steadyPerDay: 10 })).toBe(76);
    expect(dailyAllowance(q, now, { ...opts, steadyPerDay: 10 }, true)).toBe(150);
    expect(dailyAllowance(q, now, { reserve: 50, cap: 1000, steadyPerDay: 10 }, true)).toBe(477);
    // never below the even spread, never into the reserve
    expect(dailyAllowance({ ...q, used: 940 }, now, { ...opts, steadyPerDay: 10 }, true)).toBe(1); // = the even spread
    expect(dailyAllowance({ ...q, used: 960 }, now, { ...opts, steadyPerDay: 10 }, true)).toBe(0);
  });
  it("treats a passed reset date as a fresh month", () => {
    const q = effectiveQuota({ granted: 1000, used: 990, reset: "2026-12-01T00:00:00Z" }, at("2026-12-02T10:00:00Z"));
    expect(q).toEqual({ granted: 1000, used: 0, reset: "2027-01-01T00:00:00.000Z" });
  });
});

describe("LinksBudget", () => {
  const now = at("2026-11-23T05:09:00Z");
  const quota = { granted: 1000, used: 4, reset: "2026-12-01T00:00:00Z" };

  it("allows one probe call while the quota is unknown, then learns the allowance", () => {
    const b = new LinksBudget(null, now, Infinity, opts);
    expect(b.remaining()).toBe(1);
    b.observe({ granted: 1000, used: 5, reset: "2026-12-01T00:00:00Z" }); // that call made it 5
    // allowance from used=4 at day start: floor((1000-4-50)/8) = 118; 1 spent
    expect(b.state).toMatchObject({ usedAtStart: 4, allowance: 118 });
    expect(b.remaining()).toBe(117);
  });
  it("tracks spending from the API's own used counter and honours maxCalls", () => {
    const b = new LinksBudget(null, now, 20, opts, quota);
    expect(b.remaining()).toBe(20); // min(118, 20)
    b.observe({ ...quota, used: 14 }, 10);
    expect(b.remaining()).toBe(10);
  });
  it("keeps today's allowance when it already ran today", () => {
    const day = { date: "2026-11-23", usedAtStart: 4, allowance: 118, reset: "2026-12-01T00:00:00Z" };
    const b = new LinksBudget(day, now, Infinity, opts, { ...quota, used: 100 });
    expect(b.remaining()).toBe(22); // 118 - (100 - 4)
  });
  it("starts a new allowance on a new day", () => {
    const day = { date: "2026-11-22", usedAtStart: 4, allowance: 118, reset: "2026-12-01T00:00:00Z" };
    const b = new LinksBudget(day, now, Infinity, opts, { ...quota, used: 122 });
    expect(b.state).toMatchObject({ date: "2026-11-23", usedAtStart: 122, allowance: Math.floor((1000 - 122 - 50) / 8) });
  });
  it("never dips into the reserve", () => {
    const b = new LinksBudget(null, at("2026-11-30T12:00:00Z"), Infinity, { reserve: 50, cap: 150 }, { granted: 1000, used: 960, reset: "2026-12-01T00:00:00Z" });
    expect(b.remaining()).toBe(0);
  });
});

describe("sweep rules", () => {
  const cfg = { sweepMinBacklog: 30, sweepRetryDays: 60 };
  const now = at("2026-11-24T05:00:00Z");
  it("picks the year with the biggest backlog (at least the minimum), keeping one in progress", () => {
    const counts = [{ year: 2026, n: 150 }, { year: 2025, n: 1200 }, { year: 2024, n: 10 }];
    expect(pickSweepYear(counts, { year: null, finished: {} }, now, cfg)).toBe(2025);
    expect(pickSweepYear(counts, { year: 2026, finished: {} }, now, cfg)).toBe(2026);
    expect(pickSweepYear([{ year: 2025, n: 29 }], { year: null, finished: {} }, now, cfg)).toBeNull();
  });
  it("skips a year swept recently, but not one swept long ago, and drops an in-progress year with no backlog left", () => {
    const counts = [{ year: 2026, n: 150 }, { year: 2025, n: 1200 }];
    expect(pickSweepYear(counts, { year: null, finished: { "2025": "2026-11-01T00:00:00Z" } }, now, cfg)).toBe(2026);
    expect(pickSweepYear(counts, { year: null, finished: { "2025": "2026-08-01T00:00:00Z" } }, now, cfg)).toBe(2025);
    expect(pickSweepYear([{ year: 2025, n: 5 }, { year: 2026, n: 40 }], { year: 2025, finished: {} }, now, cfg)).toBe(2026);
  });
  it("stops when the last three pages found fewer than the minimum per page", () => {
    expect(sweepShouldStop([0, 0], 3)).toBe(false);
    // nothing found yet: the covered top of the list is skipped through for `warmup` pages
    expect(sweepShouldStop([0, 0, 0, 0, 0], 3, 3, 6)).toBe(false);
    expect(sweepShouldStop([0, 0, 0, 0, 0, 0], 3, 3, 6)).toBe(true);
    expect(sweepShouldStop([9, 8, 1, 1, 1], 3)).toBe(true); // avg 1
    expect(sweepShouldStop([1, 1, 12, 9, 6], 3)).toBe(false);
  });
});

const QUOTA_HEADERS = (used: number) => ({ "x-quota-granted": "1000", "x-quota-used": String(used), "x-quota-reset": "2026-12-01T00:00:00Z" });
const netflixOpt = (id: number) => [{ service: { id: "netflix" }, type: "subscription", link: `https://www.netflix.com/title/${id}` }];

async function freshDb(): Promise<SyncDb> {
  const d = drizzle("memory://", { schema });
  await migrate(d as never, { migrationsFolder: "./drizzle" });
  const db = d as unknown as SyncDb;
  await db.insert(schema.services).values([{ key: "netflix", name: "Netflix" }, { key: "hulu", name: "Hulu" }]);
  await db.insert(schema.providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 15, name: "Hulu", serviceKey: "hulu" }]);
  return db;
}
const mk = (id: number, o: Partial<typeof schema.movies.$inferInsert> = {}) => ({
  tmdbId: id,
  title: `M${id}`,
  sortTitle: `m${id}`,
  homeReleaseDate: "2026-03-01",
  usTheatricalDate: "2026-02-01",
  isListed: true,
  isAvailable: true,
  ...o,
});

describe("runLinksSync: per-movie lookups (small backlog, mocked API, no network)", () => {
  let db: SyncDb;
  const paths: string[] = [];
  beforeAll(async () => {
    process.env.STREAMING_AVAILABILITY_API_KEY = "k";
    db = await freshDb();
    await db.insert(schema.movies).values([
      mk(1, { homeReleaseDate: "2026-03-01", tmdbPopularity: 5 }),
      mk(2, { homeReleaseDate: "2026-04-01", tmdbPopularity: 9 }),
      mk(3, { homeReleaseDate: "2026-04-20", tmdbPopularity: 50 }),
      mk(4, { homeReleaseDate: "2026-04-10", tmdbPopularity: 99 }), // same month as 2: more popular goes first
      mk(5, { homeReleaseDate: "2026-05-01", usTheatricalDate: "2010-05-01", usDigitalDate: "2010-09-01" }), // old film just added to a service
      mk(6, { homeReleaseDate: "2026-05-01", isListed: false }),
    ]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("looks up listed, recent movies newest month first and most popular first; never old or unlisted ones; 404s are free", async () => {
    let used = 10;
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      const id = Number(url.pathname.split("/").pop());
      if (id === 2) return new Response("{}", { status: 404, headers: QUOTA_HEADERS(used) });
      used++;
      return new Response(JSON.stringify({ tmdbId: `movie/${id}`, streamingOptions: { us: netflixOpt(id) } }), { status: 200, headers: QUOTA_HEADERS(used) });
    });
    const sum = await runLinksSync(db, { now: new Date("2026-11-24T05:00:00Z"), maxCalls: 40 });
    expect(sum.sweepCalls).toBe(0); // 4 movies: far below the sweep threshold
    expect(paths).toEqual(["/v4/shows/movie/4", "/v4/shows/movie/3", "/v4/shows/movie/2", "/v4/shows/movie/1"]);
    expect(sum.calls).toBe(3); // movie 2 was a free 404
    const rows = await db.select().from(schema.movies);
    const by = Object.fromEntries(rows.map((r) => [r.tmdbId, r]));
    expect(by[5].linksFetchedAt).toBeNull();
    expect(by[6].linksFetchedAt).toBeNull();
    // Found links: refresh in 90 days. Found nothing (404): look again in 21 days.
    const days = (id: number) => Math.round((by[id].linksNextRefreshAt!.getTime() - by[id].linksFetchedAt!.getTime()) / 86_400_000);
    expect(days(3)).toBe(90);
    expect(days(2)).toBe(21);
    const [q] = await db.select().from(schema.syncState).where(eq(schema.syncState.key, "sa_quota"));
    expect(q.value).toMatchObject({ granted: 1000, reset: "2026-12-01T00:00:00Z" });
  });

  it("re-checks a movie when a service shows up in TMDB's availability without a link (not on a clock), then refreshes only what is due", async () => {
    const old = new Date("2026-10-01T00:00:00Z");
    // Movie 1 was fetched long ago and has a Netflix link; TMDB now lists Hulu too (no Hulu link) -> gap.
    // Movie 3 was fetched long ago, with a link for every service TMDB lists -> nothing to do, not due for refresh.
    await db.update(schema.movies).set({ linksFetchedAt: old, linksNextRefreshAt: new Date("2027-01-01"), homeReleaseDate: "2026-10-20" }).where(eq(schema.movies.tmdbId, 1));
    await db.update(schema.movies).set({ linksFetchedAt: old, linksNextRefreshAt: new Date("2027-01-01") }).where(eq(schema.movies.tmdbId, 3));
    await db.delete(schema.watchLinks);
    await db.insert(schema.watchLinks).values([
      { movieId: 1, serviceKey: "netflix", type: "flatrate", link: "https://www.netflix.com/title/1" },
      { movieId: 3, serviceKey: "netflix", type: "flatrate", link: "https://www.netflix.com/title/3" },
    ]);
    await db.insert(schema.availability).values([
      { movieId: 1, providerId: 8, type: "flatrate" },
      { movieId: 1, providerId: 15, type: "flatrate" },
      { movieId: 3, providerId: 8, type: "flatrate" },
    ]);
    paths.length = 0;
    let used = 20;
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      used++;
      const id = Number(url.pathname.split("/").pop());
      const opts = [...netflixOpt(id), { service: { id: "hulu" }, type: "subscription", link: `https://www.hulu.com/movie/${id}` }];
      return new Response(JSON.stringify({ tmdbId: `movie/${id}`, streamingOptions: { us: opts } }), { status: 200, headers: QUOTA_HEADERS(used) });
    });
    await runLinksSync(db, { now: new Date("2026-11-24T06:00:00Z"), maxCalls: 40 });
    // Only movie 1: movie 3 has no gap and isn't due; movie 2 (404 earlier today) has no TMDB service without a link.
    expect(paths).toEqual(["/v4/shows/movie/1"]);
    const links = await db.select().from(schema.watchLinks).where(eq(schema.watchLinks.movieId, 1));
    expect(links.map((l) => l.serviceKey).sort()).toEqual(["hulu", "netflix"]);
  });

  it("does nothing more the same day once the allowance is spent, and nothing without a key", async () => {
    paths.length = 0;
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    const again = await runLinksSync(db, { now: new Date("2026-11-24T07:00:00Z"), maxCalls: 0 });
    expect(again.calls).toBe(0);
    expect(paths).toEqual([]);
    const key = process.env.STREAMING_AVAILABILITY_API_KEY;
    delete process.env.STREAMING_AVAILABILITY_API_KEY;
    expect((await runLinksSync(db)).skipped).toMatch(/not set/);
    process.env.STREAMING_AVAILABILITY_API_KEY = key;
  });
});

describe("runLinksSync: catalog sweep for a backlog (mocked API)", () => {
  let db: SyncDb;
  const min = SYNC_CONFIG.links.sweepMinBacklog;
  beforeAll(async () => {
    process.env.STREAMING_AVAILABILITY_API_KEY = "k";
    (SYNC_CONFIG.links as { sweepMinBacklog: number }).sweepMinBacklog = 5;
    db = await freshDb();
    await db.insert(schema.syncState).values({ key: "sa_quota", value: { granted: 1000, used: 100, reset: "2026-12-01T00:00:00Z" } });
    // 2025: 12 listed movies without links (101..112); 2026: 2 (201, 202; below the threshold); 2025 unlisted movie 300 is also known.
    await db.insert(schema.movies).values([
      ...Array.from({ length: 12 }, (_, i) => mk(101 + i, { homeReleaseDate: "2025-06-01", usTheatricalDate: "2025-05-01", tmdbPopularity: 100 - i })),
      mk(201), mk(202),
      mk(300, { isListed: false, homeReleaseDate: "2025-07-01", usTheatricalDate: "2025-06-01" }),
    ]);
  });
  afterAll(() => {
    (SYNC_CONFIG.links as { sweepMinBacklog: number }).sweepMinBacklog = min;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sweeps the biggest year (newest first, all catalogs at once), stores links, stops when pages stop finding new movies, then looks up the rest one by one", async () => {
    const seen: URL[] = [];
    let used = 100;
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      used++;
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: QUOTA_HEADERS(used) });
      if (url.pathname === "/v4/shows/search/filters") {
        seen.push(url);
        const cursor = url.searchParams.get("cursor");
        const page = cursor ? Number(cursor) : 1;
        // Page 1: 8 of our movies (+ one unknown and one series-like junk id). Later pages: nothing of ours.
        const ids = page === 1 ? [101, 102, 103, 104, 105, 106, 107, 300, 999999] : [888000 + page];
        return json({
          shows: ids.map((id) => ({ tmdbId: `movie/${id}`, streamingOptions: { us: netflixOpt(id) } })),
          hasMore: true,
          nextCursor: String(page + 1),
        });
      }
      const id = Number(url.pathname.split("/").pop());
      return json({ tmdbId: `movie/${id}`, streamingOptions: { us: netflixOpt(id) } });
    });
    const sum = await runLinksSync(db, { now: new Date("2026-11-24T05:00:00Z"), maxCalls: 100, ignoreDailyAllowance: true });
    expect(sum.backlog).toBe(14);
    expect(sum.sweepYears).toEqual([2025]);
    const q = seen[0].searchParams;
    expect(q.get("year_min")).toBe("2025");
    expect(q.get("year_max")).toBe("2025");
    expect(q.get("order_by")).toBe("release_date");
    expect(q.get("show_type")).toBe("movie");
    expect(q.get("catalogs")!.split(",")).toEqual(expect.arrayContaining(["netflix", "prime", "apple", "tubi"]));
    // page 1 found 7 new movies; pages 2-4 found none: the last 3 pages average 0 < 1.5 per page -> stop after 4 pages (finding something ends the warm-up).
    expect(seen).toHaveLength(4);
    expect(sum.sweepCovered).toBe(7);
    const [sw] = await db.select().from(schema.syncState).where(eq(schema.syncState.key, "links_sweep"));
    expect(sw.value).toMatchObject({ year: null, cursor: null });
    expect((sw.value as { finished: Record<string, string> }).finished["2025"]).toBeTruthy();

    const rows = await db.select({ id: schema.movies.tmdbId, at: schema.movies.linksFetchedAt }).from(schema.movies);
    const fetched = new Set(rows.filter((r) => r.at).map((r) => r.id));
    // sweep: 101-107 and the unlisted-but-known 300; per-movie: 108-112 and 201, 202 (all of them fit in the budget)
    expect([...fetched].sort((a, b) => a - b)).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 201, 202, 300]);
    expect(sum.moviesFetched).toBe(7);
    const links = await db.select().from(schema.watchLinks).where(eq(schema.watchLinks.movieId, 300));
    expect(links).toHaveLength(1);
  });

  it("remembers where a low-yield sweep stopped and continues there later", async () => {
    const [sw] = await db.select().from(schema.syncState).where(eq(schema.syncState.key, "links_sweep"));
    expect((sw.value as { resume: Record<string, string> }).resume["2025"]).toBe("5"); // the next cursor after page 4
  });

  it("does not sweep the same year again right away", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      seen.push(new URL(String(input)).pathname);
      return new Response("{}", { status: 404, headers: QUOTA_HEADERS(120) });
    });
    await db.update(schema.movies).set({ linksFetchedAt: null }).where(inArray(schema.movies.tmdbId, [108, 109, 110, 111, 112, 101])); // backlog 6 again, same year
    await runLinksSync(db, { now: new Date("2026-11-25T05:00:00Z"), maxCalls: 50, ignoreDailyAllowance: true });
    expect(seen.some((p) => p.includes("/search/filters"))).toBe(false);
    expect(seen.filter((p) => p.startsWith("/v4/shows/movie/")).length).toBe(6);
  });

  it("sweeps the year again after the retry period, continuing at the saved cursor", async () => {
    const cursors: (string | null)[] = [];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      if (url.pathname === "/v4/shows/search/filters") cursors.push(url.searchParams.get("cursor"));
      return new Response(JSON.stringify({ shows: [], hasMore: false }), { status: url.pathname.includes("/movie/") ? 404 : 200, headers: QUOTA_HEADERS(130) });
    });
    await db.update(schema.movies).set({ linksFetchedAt: null }).where(inArray(schema.movies.tmdbId, [101, 102, 103, 104, 105, 106]));
    await runLinksSync(db, { now: new Date("2027-01-30T05:00:00Z"), maxCalls: 50, ignoreDailyAllowance: true });
    expect(cursors).toEqual(["5"]);
  });

  it("counts the backlog per first-release year, ignoring old and unlisted movies", async () => {
    const d = await freshDb();
    await d.insert(schema.movies).values([
      mk(1, { usTheatricalDate: "2025-03-01" }),
      mk(2, { usTheatricalDate: "2026-03-01" }),
      mk(3, { usTheatricalDate: "2010-03-01", usDigitalDate: "2010-06-01" }),
      mk(4, { isListed: false }),
      mk(5, { usTheatricalDate: null, usDigitalDate: null, homeReleaseDate: "2026-02-01" }),
    ]);
    const counts = (await backlogByYear(d)).sort((a, b) => a.year - b.year);
    expect(counts).toEqual([{ year: 2025, n: 1 }, { year: 2026, n: 2 }]);
  });
});
