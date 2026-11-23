import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import tmdbMovie from "../lib/__fixtures__/tmdb-movie.json";
import { listNotifications } from "../lib/notifications";
import { dueForRatings, syncMovie, type SyncDb } from "./run";
import { SYNC_CONFIG } from "./config";
import { nextRefreshAt } from "./logic";
import { clearPassed, readList, runUpcomingSync } from "./upcoming";
import { notifyNowInTheaters, notifyNowStreaming } from "./watchlist";

const { movies, ratings, syncState, notifications, userTitles, user, availability, providers, services } = schema;
const NOW = new Date("2026-11-23T15:00:00Z"); // 10:00 in New York
const TODAY = "2026-11-23";
const day = (n: number) => new Date(Date.parse(TODAY + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

let db: SyncDb;
beforeAll(async () => {
  const d = drizzle(mkdtempSync(join(tmpdir(), "pg-up-")), { schema });
  await migrate(d, { migrationsFolder: "./drizzle" });
  db = d as unknown as SyncDb;
});
beforeEach(async () => {
  await db.delete(notifications);
  await db.delete(userTitles);
  await db.delete(availability);
  await db.delete(ratings);
  await db.delete(movies);
  await db.delete(syncState);
});
afterEach(() => vi.unstubAllGlobals());

const movie = (tmdbId: number, over: Partial<typeof movies.$inferInsert> = {}) =>
  db.insert(movies).values({ tmdbId, title: `Movie ${tmdbId}`, sortTitle: `movie ${tmdbId}`, ...over });
const dates = async (id: number) => {
  const [m] = await db.select().from(movies).where(eq(movies.tmdbId, id));
  return { t: m.upcomingTheatricalDate, h: m.upcomingHomeDate, s: m.upcomingHomeService };
};

describe("syncMovie stores announced upcoming dates", () => {
  // A TMDB movie with the given US release entries (and no availability).
  function mockTmdb(entries: { type: number; date: string; note?: string }[], extra: Record<string, unknown> = {}) {
    process.env.TMDB_READ_TOKEN = "t";
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      if (url.pathname.startsWith("/3/movie/")) {
        return new Response(
          JSON.stringify({
            ...tmdbMovie, id: Number(url.pathname.split("/").pop()), poster_path: "/p.jpg", popularity: 25, vote_count: 0, runtime: 110, genres: [],
            "watch/providers": { results: { US: {} } },
            release_dates: { results: [{ iso_3166_1: "US", release_dates: entries.map((e) => ({ type: e.type, release_date: `${e.date}T00:00:00.000Z`, note: e.note ?? "", certification: "PG" })) }] },
            videos: { results: [{ site: "YouTube", type: "Trailer", key: "abcdefghijk", official: true }] },
            ...extra,
          }),
          { status: 200 },
        );
      }
      return new Response("nope", { status: 404 });
    });
  }

  it("a future theatrical date and a future streaming premiere; trailer key kept; no ratings row created", async () => {
    mockTmdb([{ type: 3, date: day(12) }, { type: 4, date: day(40), note: "Netflix" }]);
    await syncMovie(db, 500);
    expect(await dates(500)).toEqual({ t: day(12), h: day(40), s: "netflix" });
    const [m] = await db.select().from(movies).where(eq(movies.tmdbId, 500));
    expect(m.trailerKey).toBe("abcdefghijk");
    expect(m.isAvailable).toBe(false);
    expect(await db.select().from(ratings)).toHaveLength(0);
  });

  it("no guessed dates: a movie with only a theatrical date has no home date", async () => {
    mockTmdb([{ type: 3, date: day(12) }]);
    await syncMovie(db, 501);
    expect(await dates(501)).toEqual({ t: day(12), h: null, s: null });
  });

  it("clears when TMDB drops the date (re-sync) and when the date passes", async () => {
    mockTmdb([{ type: 3, date: day(12) }]);
    await syncMovie(db, 502);
    expect((await dates(502)).t).toBe(day(12));
    mockTmdb([]); // TMDB removed the date
    await syncMovie(db, 502);
    expect(await dates(502)).toEqual({ t: null, h: null, s: null });

    await movie(503, { upcomingTheatricalDate: day(0), upcomingHomeDate: day(9), upcomingHomeService: "hulu" });
    expect(await clearPassed(db, TODAY)).toBe(1); // opens today → leaves Coming soon
    expect(await dates(503)).toEqual({ t: null, h: day(9), s: "hulu" });
    await db.update(movies).set({ upcomingHomeDate: day(-1) }).where(eq(movies.tmdbId, 503));
    expect(await clearPassed(db, TODAY)).toBe(1);
    expect(await dates(503)).toEqual({ t: null, h: null, s: null });
  });
});

describe("the upcoming step", () => {
  const collect = (theatrical: number[], home: number[] = []) => vi.fn(async () => ({ theatrical, home, calls: 3 }));
  const fakeSync = vi.fn(async (_db: SyncDb, id: number) => {
    await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, upcomingTheatricalDate: day(5), detailsFetchedAt: NOW }).onConflictDoUpdate({ target: movies.tmdbId, set: { upcomingTheatricalDate: day(5), detailsFetchedAt: NOW } });
  });
  beforeEach(() => {
    fakeSync.mockClear();
  });

  it("collects, syncs every candidate (plus movies already shown as upcoming), and finishes", async () => {
    await movie(9, { upcomingTheatricalDate: day(30) }); // shown already, not in TMDB's lists today
    const c = collect([1, 2], [2, 3]);
    const s = await runUpcomingSync(db, fakeSync, { deadline: Date.now() + 10_000, now: NOW, collect: c });
    expect(s).toMatchObject({ collected: 4, synced: 4, failed: 0, remaining: 0, done: true, tmdbCalls: 3 + 4 });
    expect(fakeSync.mock.calls.map((x) => x[1]).sort()).toEqual([1, 2, 3, 9]);
  });

  it("re-collects at most every 12 hours", async () => {
    const c = collect([1]);
    await runUpcomingSync(db, fakeSync, { deadline: Date.now() + 10_000, now: NOW, collect: c });
    await runUpcomingSync(db, fakeSync, { deadline: Date.now() + 10_000, now: new Date(NOW.getTime() + 11 * 3_600_000), collect: c });
    expect(c).toHaveBeenCalledTimes(1);
    await runUpcomingSync(db, fakeSync, { deadline: Date.now() + 10_000, now: new Date(NOW.getTime() + 13 * 3_600_000), collect: c });
    expect(c).toHaveBeenCalledTimes(2);
  });

  it("is resumable: past the deadline it stops and the next call continues", async () => {
    const c = collect(Array.from({ length: 20 }, (_, i) => i + 100));
    const first = await runUpcomingSync(db, fakeSync, { deadline: Date.now() - 1, now: NOW, collect: c });
    expect(first).toMatchObject({ synced: 0, remaining: 20, done: false });
    const second = await runUpcomingSync(db, fakeSync, { deadline: Date.now() + 10_000, now: NOW, collect: c });
    expect(second).toMatchObject({ synced: 20, remaining: 0, done: true });
    expect(c).toHaveBeenCalledTimes(1);
  });

  it("skips movies whose details are fresh (unless refetching), and a failure doesn't stop the rest", async () => {
    await movie(1, { detailsFetchedAt: new Date(NOW.getTime() - 3_600_000) });
    const failing = vi.fn(async (_d: SyncDb, id: number) => {
      if (id === 3) throw new Error("TMDB down");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await runUpcomingSync(db, failing, { deadline: Date.now() + 10_000, now: NOW, collect: collect([1, 2, 3]) });
    err.mockRestore();
    expect(failing.mock.calls.map((x) => x[1]).sort()).toEqual([2, 3]);
    expect(s).toMatchObject({ synced: 2, failed: 1, done: true });
  });

  it("clears dates that have passed when the cycle ends", async () => {
    await movie(7, { upcomingTheatricalDate: day(0), detailsFetchedAt: NOW });
    await runUpcomingSync(db, async () => {}, { deadline: Date.now() + 10_000, now: NOW, collect: collect([]) });
    expect((await dates(7)).t).toBeNull();
  });

  it("reads discover lists page by page and stops once movies get unpopular", async () => {
    const pages = [
      { page: 1, total_pages: 5, total_results: 100, results: [{ id: 1, title: "a", popularity: 50 }] },
      { page: 2, total_pages: 5, total_results: 100, results: [{ id: 2, title: "b", popularity: 0.4 }] },
      { page: 3, total_pages: 5, total_results: 100, results: [{ id: 3, title: "c", popularity: 40 }] },
    ];
    const page = vi.fn(async (n: number) => pages[n - 1]);
    const r = await readList(page);
    expect(r.ids).toEqual([1, 2]); // page 2's best is below the floor: stop
    expect(r.calls).toBe(2);
  });
});

describe("ratings queue", () => {
  // dueForRatings reads the real clock, so these dates are relative to it
  const real = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const due = async () => (await dueForRatings(db, 50)).map((d) => d.id).sort();

  it("includes upcoming movies (theatrical or home date still ahead) so early scores show", async () => {
    await movie(1, { upcomingTheatricalDate: real(10), usTheatricalDate: real(10) }); // in-theaters soon (not at home)
    await movie(2, { upcomingHomeDate: real(7), upcomingHomeService: "netflix" }); // home coming-soon
    await movie(3, { upcomingTheatricalDate: real(40), upcomingHomeDate: real(80) });
    await movie(4, { adult: true, upcomingTheatricalDate: real(10) }); // adult never
    await movie(5, {}); // nothing announced, not at home, not in theaters
    expect(await due()).toEqual([1, 2, 3]);
    const rows = await dueForRatings(db, 50);
    expect(rows.every((r) => r.upcoming)).toBe(true);
  });

  it("a date that has arrived is no longer 'upcoming' but the movie stays in the queue when it is in theaters / at home", async () => {
    await movie(6, { upcomingTheatricalDate: real(-1), usTheatricalDate: real(-1) }); // stale date, not flagged yet: out
    await movie(7, { inTheaters: true, usTheatricalDate: real(-3), upcomingTheatricalDate: null });
    expect(await due()).toEqual([7]);
    expect((await dueForRatings(db, 50)).find((r) => r.id === 7)!.upcoming).toBe(false);
  });

  it("not due again until nextRefreshAt", async () => {
    await movie(8, { upcomingHomeDate: real(7) });
    await db.insert(ratings).values({ movieId: 8, fetchedAt: new Date(), nextRefreshAt: new Date(Date.now() + 86_400_000) });
    expect(await due()).toEqual([]);
    await db.update(ratings).set({ nextRefreshAt: new Date(Date.now() - 1000) }).where(eq(ratings.movieId, 8));
    expect(await due()).toEqual([8]);
  });

  it("runRatings: one batched call stores early scores and schedules the next refresh in 3 days (2 in theaters)", async () => {
    process.env.MDBLIST_API_KEY = "k";
    await movie(20, { upcomingTheatricalDate: real(30), usTheatricalDate: real(30) });
    await movie(21, { upcomingHomeDate: real(9) });
    await movie(22, { upcomingTheatricalDate: real(2), usTheatricalDate: real(2), inTheaters: true });
    const posts: string[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init?: RequestInit) => {
      posts.push(String(init?.body));
      return new Response(
        JSON.stringify([{ ids: { tmdb: 20 }, ratings: [{ source: "tomatoes", value: 91, votes: 120 }, { source: "imdb", value: 7.6, votes: 2100 }] }]),
        { status: 200 },
      );
    });
    const { runRatings } = await import("./run");
    const r = await runRatings(db, Date.now() + 10_000);
    expect(r.fetched).toBe(3);
    expect(r.calls).toBe(1); // all three in one batched POST
    expect(JSON.parse(posts[0]).ids.sort()).toEqual([20, 21, 22]);
    const [a] = await db.select().from(ratings).where(eq(ratings.movieId, 20));
    expect(a.rtCritic).toBe(91);
    expect(a.imdbRating).toBe(7.6);
    const d = async (id: number) => {
      const [x] = await db.select().from(ratings).where(eq(ratings.movieId, id));
      return Math.round((x.nextRefreshAt!.getTime() - x.fetchedAt!.getTime()) / 86_400_000);
    };
    expect(await d(20)).toBe(3);
    expect(await d(21)).toBe(3);
    expect(await d(22)).toBe(2);
  });

  it("upcomingOnly (the one-off prod run) skips everything that is not upcoming", async () => {
    await movie(30, { upcomingHomeDate: real(5) });
    await movie(31, { inTheaters: true, usTheatricalDate: real(-3) });
    expect((await dueForRatings(db, 50, { upcomingOnly: true })).map((d) => d.id)).toEqual([30]);
  });

  it("in-theaters movies come first in the queue", async () => {
    await movie(9, { upcomingHomeDate: real(5) });
    await movie(10, { inTheaters: true, usTheatricalDate: real(-3) });
    expect((await dueForRatings(db, 50)).map((d) => d.id)).toEqual([10, 9]);
  });

  it("refresh cadence: upcoming every 3 days (whatever the future home date says), in theaters keeps 2, out movies keep their tier", () => {
    const now = new Date("2026-11-23T15:00:00Z");
    const days = (d: Date) => Math.round((d.getTime() - now.getTime()) / 86_400_000);
    expect(days(nextRefreshAt(null, now, SYNC_CONFIG, false, true))).toBe(3);
    expect(days(nextRefreshAt("2026-12-10", now, SYNC_CONFIG, false, true))).toBe(3); // future home date: not the 2-day "new" tier
    expect(days(nextRefreshAt("2026-12-10", now, SYNC_CONFIG, true, true))).toBe(2); // also in theaters
    expect(days(nextRefreshAt("2026-11-20", now, SYNC_CONFIG, false, true))).toBe(2); // out 3 days: the fast tier wins
    expect(days(nextRefreshAt("2026-01-01", now, SYNC_CONFIG, false, true))).toBe(3); // old movie, new premiere
    expect(days(nextRefreshAt("2026-01-01", now))).toBe(30); // normal movies unchanged
  });
});

describe("'now in theaters' notifications", () => {
  const makeUser = (id: string) => db.insert(user).values({ id, name: id, email: `${id}@example.com` }).onConflictDoNothing();
  const save = (userId: string, tmdbId: number, savedAt: string, status: "want_to_watch" | "watched" = "want_to_watch") =>
    db.insert(userTitles).values({ userId, tmdbId, status, mediaType: "movie", availableAtAdd: false, addedAt: new Date(savedAt), statusChangedAt: new Date(savedAt) });
  const types = async (id: string) => (await db.select().from(notifications).where(eq(notifications.userId, id))).map((n) => `${n.type}:${n.tmdbId}`).sort();

  beforeEach(async () => {
    await Promise.all(["a", "b", "c"].map(makeUser));
    await db.insert(services).values({ key: "netflix", name: "Netflix", sortOrder: 1 }).onConflictDoNothing();
    await db.insert(providers).values({ id: 8, name: "Netflix", serviceKey: "netflix" }).onConflictDoNothing();
  });

  it("opening day: one notification per user and movie, saved before opening only; reruns add none", async () => {
    await movie(10, { usTheatricalDate: TODAY, posterPath: "/p.jpg" });
    await save("a", 10, "2026-11-01T12:00:00Z"); // saved before: notified
    await save("b", 10, "2026-11-23T01:00:00Z"); // 8 pm the evening before, New York time: still before opening day
    await save("c", 10, "2026-11-23T14:00:00Z", "watched"); // not on Want to watch
    expect(await notifyNowInTheaters(db, NOW)).toBe(2);
    expect(await notifyNowInTheaters(db, NOW)).toBe(0);
    expect(await notifyNowInTheaters(db, new Date(NOW.getTime() + 86_400_000))).toBe(0);
    expect(await types("a")).toEqual(["now_in_theaters:10"]);
    expect(await types("c")).toEqual([]);
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, "a"));
    expect(n.payload).toEqual({ title: "Movie 10", posterPath: "/p.jpg" });
  });

  it("not before the date; not for movies saved after they opened; not for ones that opened long ago", async () => {
    await movie(11, { usTheatricalDate: day(1) });
    await movie(12, { usTheatricalDate: day(-3) });
    await movie(13, { usTheatricalDate: day(-30) });
    await save("a", 11, "2026-11-01T12:00:00Z");
    await save("a", 12, "2026-11-22T12:00:00Z"); // saved after it opened
    await save("a", 13, "2026-09-01T12:00:00Z");
    expect(await notifyNowInTheaters(db, NOW)).toBe(0);
    expect(await notifyNowInTheaters(db, new Date(NOW.getTime() + 86_400_000))).toBe(1); // tomorrow, 11 opens
    expect(await types("a")).toEqual(["now_in_theaters:11"]);
  });

  it("a day-and-date release (already available) gets 'now streaming' only", async () => {
    await movie(14, { usTheatricalDate: TODAY, isAvailable: true });
    await save("a", 14, "2026-11-01T12:00:00Z");
    expect(await notifyNowInTheaters(db, NOW)).toBe(0);
  });

  it("the movie can still send 'now streaming' later: one notification per type", async () => {
    await movie(15, { usTheatricalDate: TODAY, title: "Later" });
    await save("a", 15, "2026-11-01T12:00:00Z");
    expect(await notifyNowInTheaters(db, NOW)).toBe(1);
    // a few weeks later it reaches Netflix
    await movie(15, {}).onConflictDoNothing();
    await db.update(movies).set({ isAvailable: true }).where(eq(movies.tmdbId, 15));
    await db.insert(availability).values({ movieId: 15, providerId: 8, type: "flatrate" });
    expect(await notifyNowStreaming(db)).toBe(1);
    expect(await notifyNowStreaming(db)).toBe(0);
    expect(await notifyNowInTheaters(db, new Date(NOW.getTime() + 20 * 86_400_000))).toBe(0);
    expect(await types("a")).toEqual(["now_in_theaters:15", "now_streaming:15"]);
    const list = await listNotifications(db, "a");
    expect(list.map((x) => x.type).sort()).toEqual(["now_in_theaters", "now_streaming"]);
    const [wl] = await db.select().from(userTitles).where(and(eq(userTitles.userId, "a"), eq(userTitles.tmdbId, 15)));
    expect(wl.notifiedAt).not.toBeNull(); // set by "now streaming" only
  });
});
