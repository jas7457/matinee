/** Arrival refresh: titles whose announced home date has come are re-read on every run until they arrive (or the grace period ends). */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import tmdbMovie from "../lib/__fixtures__/tmdb-movie.json";
import { addDays, todayUS } from "../lib/format";
import { soonCondCountry } from "../lib/soon-sql";
import { SYNC_CONFIG } from "./config";
import { syncMovie, type SyncDb } from "./run";
import { arrivalDue, runArrivalRefresh } from "./upcoming";
import { runWatchlistSync } from "./watchlist";

const { movies, titleCountry, ratings, syncState, notifications, userTitles, user, availability, providers, services } = schema;
const d = (n: number) => addDays(todayUS(), n);
const HOURS_AGO = (h: number) => new Date(Date.now() - h * 3_600_000);

let db: SyncDb;
beforeAll(async () => {
  const p = drizzle(mkdtempSync(join(tmpdir(), "pg-arrival-")), { schema });
  await migrate(p, { migrationsFolder: "./drizzle" });
  db = p as unknown as SyncDb;
});
beforeEach(async () => {
  await db.delete(notifications);
  await db.delete(userTitles);
  await db.delete(availability);
  await db.delete(ratings);
  await db.delete(movies);
  await db.delete(syncState);
  await db.insert(services).values([{ key: "netflix", name: "Netflix", sortOrder: 1 }, { key: "apple-tv", name: "Apple TV", sortOrder: 2 }]).onConflictDoNothing();
  await db.insert(providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 2, name: "Apple TV", serviceKey: "apple-tv" }]).onConflictDoNothing();
});
afterEach(() => vi.unstubAllGlobals());

type Offer = { provider_id: number; provider_name: string; logo_path: string; display_priority: number };
const RENT: Offer = { provider_id: 2, provider_name: "Apple TV", logo_path: "/a.jpg", display_priority: 1 };
const NETFLIX: Offer = { provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg", display_priority: 1 };
let calls: number[] = [];
/** TMDB answers for any movie: US release entries and US offers. */
function mockTmdb(entries: { type: number; date: string; note?: string }[], us: { flatrate?: Offer[]; rent?: Offer[] } = {}) {
  process.env.TMDB_READ_TOKEN = "t";
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(String(input));
    if (url.pathname.startsWith("/3/movie/")) {
      const id = Number(url.pathname.split("/").pop());
      calls.push(id);
      return new Response(
        JSON.stringify({
          ...tmdbMovie, id, poster_path: "/p.jpg", popularity: 25, vote_count: 80, runtime: 110, genres: [],
          "watch/providers": { results: { US: us } },
          release_dates: { results: [{ iso_3166_1: "US", release_dates: entries.map((e) => ({ type: e.type, release_date: `${e.date}T00:00:00.000Z`, note: e.note ?? "", certification: "PG" })) }] },
          videos: { results: [] },
        }),
        { status: 200 },
      );
    }
    return new Response("nope", { status: 404 });
  });
}
beforeEach(() => { calls = []; });

const row = async (id: number) => {
  const [m] = await db.select().from(movies).where(eq(movies.tmdbId, id));
  const [c] = await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id), eq(titleCountry.country, "US")));
  return { m, c };
};
const inComingSoon = async (id: number) => {
  const r = await db.select({ id: titleCountry.tmdbId }).from(titleCountry).where(and(eq(titleCountry.tmdbId, id), eq(titleCountry.country, "US"), soonCondCountry("home", todayUS())));
  return r.length > 0;
};
/** A title as the last sync left it: announced date, no offers, details read `hoursAgo` hours ago. */
async function waiting(id: number, over: Partial<typeof movies.$inferInsert> = {}, hoursAgo = 5) {
  await db.insert(movies).values({
    tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, posterPath: "/p.jpg", tmdbPopularity: 25, tmdbVoteCount: 80, runtime: 110,
    usTheatricalDate: d(-40), usDigitalDate: d(-1), upcomingHomeDate: d(-1), isAvailable: false, isListed: false, detailsFetchedAt: HOURS_AGO(hoursAgo), ...over,
  });
}

describe("who is due", () => {
  it("yesterday's digital date with no offers is due on the next run; so is a date that is today or tomorrow", async () => {
    await waiting(1, { upcomingHomeDate: d(-1) });
    await waiting(2, { upcomingHomeDate: d(0) });
    await waiting(3, { upcomingHomeDate: d(1) });
    expect(await arrivalDue(db, new Date())).toEqual([1, 2, 3]); // soonest date first
  });

  it("not due: a date two days ahead, one past the grace period, a title without a date, one read a moment ago", async () => {
    await waiting(4, { upcomingHomeDate: d(2) });
    await waiting(5, { upcomingHomeDate: d(-SYNC_CONFIG.upcoming.arrivalGraceDays - 1) });
    await waiting(6, { upcomingHomeDate: null });
    await waiting(7, { upcomingHomeDate: d(-1) }, 0.5); // read half an hour ago (an earlier runSync call of the same job)
    expect(await arrivalDue(db, new Date())).toEqual([]);
    await waiting(8, { upcomingHomeDate: d(-SYNC_CONFIG.upcoming.arrivalGraceDays) }); // the last day of the grace period still counts
    expect(await arrivalDue(db, new Date())).toEqual([8]);
  });

  it("re-read on every run: due again 2+ hours after its last read, for as long as it hasn't arrived", async () => {
    await waiting(9, { upcomingHomeDate: d(0) }, 6);
    mockTmdb([{ type: 3, date: d(-40) }, { type: 4, date: d(0) }]); // still no offers
    expect((await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 })).refreshed).toBe(1);
    expect(calls).toEqual([9]);
    expect(await arrivalDue(db, new Date())).toEqual([]); // just read: the job's next runSync call skips it
    expect((await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 })).due).toBe(0);
    await db.update(movies).set({ detailsFetchedAt: HOURS_AGO(6) }).where(eq(movies.tmdbId, 9)); // the next scheduled run
    expect(await arrivalDue(db, new Date())).toEqual([9]);
    expect((await row(9)).c.upcomingHomeDate).toBe(d(0)); // still waiting, still listed
  });

  it("at most 300 per run, soonest date first, then the most popular", async () => {
    for (let i = 0; i < 4; i++) await waiting(100 + i, { upcomingHomeDate: d(i < 2 ? -2 : 0), tmdbPopularity: i === 1 ? 90 : 10 });
    expect(await arrivalDue(db, new Date())).toEqual([101, 100, 103, 102]);
    expect(await arrivalDue(db, new Date(), "US", { ...SYNC_CONFIG.upcoming, arrival: { ...SYNC_CONFIG.upcoming.arrival, maxPerRun: 3 } })).toEqual([101, 100, 103]);
  });
});

describe("arrival", () => {
  it("a plain digital release: offers appear → leaves Coming soon, enters Now with the release day as its home date, 'now streaming' fires", async () => {
    await waiting(200, { upcomingHomeDate: d(-1), usDigitalDate: d(-1), homeReleaseDate: d(-1) });
    await db.insert(user).values({ id: "u", name: "u", email: "u@example.com" });
    await db.insert(userTitles).values({ userId: "u", tmdbId: 200, mediaType: "movie", status: "want_to_watch", availableAtAdd: false });
    expect(await inComingSoon(200)).toBe(true);

    mockTmdb([{ type: 3, date: d(-40) }, { type: 4, date: d(-1) }], { rent: [RENT] });
    const s = await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 });
    expect(s).toEqual({ due: 1, refreshed: 1, failed: 0 });

    const { m, c } = await row(200);
    expect(await inComingSoon(200)).toBe(false);
    expect(c.upcomingHomeDate).toBeNull();
    expect(c.isAvailable).toBe(true);
    expect(c.isListed).toBe(true); // in Now
    expect(c.homeReleaseDate).toBe(d(-1)); // the release day, not the day we noticed it
    expect(m.homeReleaseDate).toBe(d(-1));
    expect(await arrivalDue(db, new Date(Date.now() + 10 * 3_600_000))).toEqual([]); // nothing left to re-read

    // the watchlist step of the same run announces it
    const w = await runWatchlistSync(db, syncMovie, { deadline: Date.now() + 60_000 });
    expect(w.notified).toBe(1);
    expect((await db.select().from(notifications)).map((n) => `${n.type}:${n.tmdbId}`)).toEqual(["now_streaming:200"]);
  });

  it("a pre-order sighting before the digital date doesn't pull the home date back (Club Kid: 'seen' Dec 6, digital Dec 22)", async () => {
    await waiting(210, { upcomingHomeDate: d(-1), usDigitalDate: d(-1), firstSeenAvailable: d(-17), homeReleaseDate: d(-17) });
    mockTmdb([{ type: 2, date: d(-40) }, { type: 4, date: d(-1) }], { rent: [RENT] });
    await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 });
    const { c } = await row(210);
    expect(c.isAvailable).toBe(true);
    expect(c.homeReleaseDate).toBe(d(-1));
  });

  it("a streaming premiere waits for its service: rent / buy only keeps it due; on the service it clears", async () => {
    // Already at home (rent / buy since long ago), "Netflix" premiere today.
    await waiting(220, { upcomingHomeDate: d(0), upcomingHomeService: "netflix", usDigitalDate: d(-60), homeReleaseDate: d(-60), isAvailable: true, isListed: true, firstSeenAvailable: d(-60) });
    const entries = [{ type: 3, date: d(-90) }, { type: 4, date: d(-60) }, { type: 4, date: d(0), note: "Netflix" }];

    mockTmdb(entries, { rent: [RENT] }); // still only rent / buy at the premiere day
    await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 });
    let r = await row(220);
    expect(r.c.upcomingHomeDate).toBe(d(0));
    expect(r.c.upcomingHomeService).toBe("netflix");
    expect(r.c.homeReleaseDate).toBe(d(-60));
    await db.update(movies).set({ detailsFetchedAt: HOURS_AGO(6) }).where(eq(movies.tmdbId, 220));
    expect(await arrivalDue(db, new Date())).toEqual([220]); // keeps being re-read

    mockTmdb(entries, { flatrate: [NETFLIX], rent: [RENT] }); // it lands on Netflix
    await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 });
    r = await row(220);
    expect(r.c.upcomingHomeDate).toBeNull();
    expect(r.c.upcomingHomeService).toBeNull();
    expect(r.c.homeReleaseDate).toBe(d(-60)); // Now still sorts by the first day it could be watched at home (rent since 60 days ago): it doesn't rise
    expect(await arrivalDue(db, new Date(Date.now() + 10 * 3_600_000))).toEqual([]);
  });

  it("a read that fails leaves the title due (it is retried on the next run) and doesn't stop the others", async () => {
    await waiting(230, { upcomingHomeDate: d(-1) });
    await waiting(231, { upcomingHomeDate: d(-1) });
    process.env.TMDB_READ_TOKEN = "t";
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const id = Number(new URL(String(input)).pathname.split("/").pop());
      if (id === 230) return new Response("boom", { status: 500 });
      return new Response(JSON.stringify({ ...tmdbMovie, id, poster_path: "/p.jpg", popularity: 25, vote_count: 80, runtime: 110, genres: [], "watch/providers": { results: { US: {} } }, release_dates: { results: [] } }), { status: 200 });
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await runArrivalRefresh(db, syncMovie, { deadline: Date.now() + 60_000 });
    expect(s).toEqual({ due: 2, refreshed: 1, failed: 1 });
    expect(await arrivalDue(db, new Date())).toEqual([230]);
  });
});
