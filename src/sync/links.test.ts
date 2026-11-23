import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import { dailyAllowance, daysUntilReset, effectiveQuota, LinksBudget, runLinksSync } from "./links";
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

describe("runLinksSync (mocked API, no network)", () => {
  let db: SyncDb;
  const calls: string[] = [];
  beforeAll(async () => {
    process.env.STREAMING_AVAILABILITY_API_KEY = "k";
    const d = drizzle("memory://", { schema });
    await migrate(d as never, { migrationsFolder: "./drizzle" });
    db = d as unknown as SyncDb;
    await db.insert(schema.services).values([{ key: "netflix", name: "Netflix" }, { key: "hulu", name: "Hulu" }]);
    await db.insert(schema.providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 15, name: "Hulu", serviceKey: "hulu" }]);
    const mk = (id: number, home: string) => ({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, homeReleaseDate: home, isListed: true, isAvailable: true });
    await db.insert(schema.movies).values([mk(1, "2026-03-01"), mk(2, "2026-04-01"), mk(3, "2026-05-01")]);
    await db.insert(schema.availability).values([{ movieId: 1, providerId: 8, type: "flatrate" }]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("bulk-stores links for known movies, then looks up the newest remaining one per call", async () => {
    const quota = (used: number) => ({ "x-quota-granted": "1000", "x-quota-used": String(used), "x-quota-reset": "2026-12-01T00:00:00Z" });
    let used = 10;
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      calls.push(url.pathname + (url.searchParams.get("catalogs") ? `?${url.searchParams.get("catalogs")}` : ""));
      used++;
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: quota(used) });
      if (url.pathname === "/v4/shows/search/filters") {
        // Only the netflix catalog has anything; movie 1 is ours, 999 is not.
        if (url.searchParams.get("catalogs") !== "netflix") return json({ shows: [], hasMore: false });
        return json({
          shows: [
            { tmdbId: "movie/1", streamingOptions: { us: [{ service: { id: "netflix" }, type: "subscription", link: "https://www.netflix.com/title/1" }] } },
            { tmdbId: "movie/999", streamingOptions: { us: [{ service: { id: "netflix" }, type: "subscription", link: "https://www.netflix.com/title/999" }] } },
          ],
          hasMore: false,
        });
      }
      if (url.pathname === "/v4/shows/movie/3")
        return json({ tmdbId: "movie/3", streamingOptions: { us: [{ service: { id: "hulu" }, type: "subscription", link: "https://www.hulu.com/movie/3" }] } });
      return json({ message: "not found" }, 404); // movie 2
    });
    const sum = await runLinksSync(db, { now: new Date("2026-11-23T05:00:00Z"), maxCalls: 40 });
    expect(sum.calls).toBeLessThanOrEqual(40);
    expect(sum.bulkMatched).toBe(1);
    expect(sum.bulkDone).toBe(true);
    const links = await db.select().from(schema.watchLinks);
    expect(links.map((l) => `${l.movieId}:${l.serviceKey}:${l.link}`).sort()).toEqual([
      "1:netflix:https://www.netflix.com/title/1",
      "3:hulu:https://www.hulu.com/movie/3",
    ]);
    // Movies 2 (404) and 3 were looked up individually, newest first; movie 1 was covered by the bulk pass.
    const per = calls.filter((c) => c.startsWith("/v4/shows/movie/"));
    expect(per).toEqual(["/v4/shows/movie/3", "/v4/shows/movie/2"]);
    const rows = await db.select({ id: schema.movies.tmdbId, at: schema.movies.linksFetchedAt, next: schema.movies.linksNextRefreshAt }).from(schema.movies);
    expect(rows.every((r) => r.at && r.next)).toBe(true);
    // Quota state is remembered for the next run.
    const [q] = await db.select().from(schema.syncState).where(eq(schema.syncState.key, "sa_quota"));
    expect(q.value).toMatchObject({ granted: 1000, reset: "2026-12-01T00:00:00Z" });
  });

  it("does nothing more the same day once the allowance is spent, and nothing without a key", async () => {
    calls.length = 0;
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    const again = await runLinksSync(db, { now: new Date("2026-11-23T06:00:00Z"), maxCalls: 0 });
    expect(again.calls).toBe(0);
    expect(calls).toEqual([]);
    const key = process.env.STREAMING_AVAILABILITY_API_KEY;
    delete process.env.STREAMING_AVAILABILITY_API_KEY;
    expect((await runLinksSync(db)).skipped).toMatch(/not set/);
    process.env.STREAMING_AVAILABILITY_API_KEY = key;
  });
});
