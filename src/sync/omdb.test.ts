import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import type { OmdbSeasonResult } from "../lib/omdb";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { loadCandidates, runOmdbSync, storeSeasonRatings } from "./omdb";
import { OMDB_COUNTER_KEY, OMDB_DAILY_CAP, seasonDue } from "./omdb-logic";
import type { SyncDb } from "./run";

const { showSeasons, showEpisodes, userTitles, userEpisodeWatches, syncState, shows } = schema;
const today = todayUS();
const day = (n: number) => addDays(today, n);
const farFuture = Date.now() + 3_600_000;
const utc = new Date().toISOString().slice(0, 10);

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("omdb");
});
beforeEach(async () => {
  for (const t of [userEpisodeWatches, userTitles, showEpisodes, showSeasons, syncState, shows, schema.user]) await db.delete(t);
  await mkUser(db, "a");
});

/** An OMDb answer for season `n` of a seeded show: entries titled like seeded episodes ("Ep 1x2", see tmdbSeasons) so they match by title. */
const ok = (n: number, ...ratings: (number | null)[]): OmdbSeasonResult => ({ kind: "ok", episodes: ratings.map((rating, i) => ({ episode: i + 1, title: `Ep ${n}x${i + 1}`, released: null, rating, imdbId: `tt90000${i + 1}` })) });
const entry = (episode: number | null, title: string | null, released: string | null, rating: number | null = 8, imdbId: string | null = null) => ({ episode, title, released, rating, imdbId });
/** A fake OMDb: answers per "imdbId/season" (default: ok with no rating), records the requests. */
function fakeOmdb(answers: Record<string, OmdbSeasonResult | (() => OmdbSeasonResult)> = {}) {
  const calls: string[] = [];
  const fn = vi.fn(async (imdbId: string, season: number, key: string) => {
    expect(key).toBe("KEY");
    calls.push(`${imdbId}/${season}`);
    const a = answers[`${imdbId}/${season}`];
    return typeof a === "function" ? a() : (a ?? { kind: "ok", episodes: [] });
  });
  return Object.assign(fn, { calls });
}
const run = (f: ReturnType<typeof fakeOmdb>, o: { apiKey?: string | undefined; deadline?: number; maxCalls?: number; now?: Date } = {}) =>
  runOmdbSync(db, { apiKey: "apiKey" in o ? o.apiKey : "KEY", deadline: o.deadline ?? farFuture, fetchSeason: f, maxCalls: o.maxCalls, now: o.now });
const eps = (showId: number, season: number) => db.select().from(showEpisodes).where(eq(showEpisodes.showId, showId)).orderBy(showEpisodes.seasonNumber, showEpisodes.episodeNumber).then((r) => r.filter((e) => e.seasonNumber === season));
const season = async (showId: number, n: number) => (await db.select().from(showSeasons).where(eq(showSeasons.showId, showId))).find((s) => s.seasonNumber === n)!;
const counter = async () => (await db.select().from(syncState).where(eq(syncState.key, OMDB_COUNTER_KEY)))[0]?.value as { date: string; count: number } | undefined;

describe("storeSeasonRatings", () => {
  it("writes ratings + ids on the matched episodes, clears the unmatched ones, stamps the season; other seasons untouched", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-30), day(-23), day(-16)], 2: [day(-9), day(-2)] });
    await db.update(showEpisodes).set({ imdbRating: 5, imdbId: "tt555" }).where(eq(showEpisodes.showId, 1));
    const r = await storeSeasonRatings(db, 1, 1, [entry(1, "A", day(-30), 8.7, "tt11"), entry(2, "B", day(-23), null, "tt12"), entry(9, "Z", day(-100), 9, "tt19")]);
    expect(r).toEqual({ tmdb: 3, omdb: 3, matched: 2, rated: 1 }); // the entry for a date we have no episode on is ignored
    expect((await eps(1, 1)).map((e) => [e.episodeNumber, e.imdbRating, e.imdbId])).toEqual([[1, 8.7, "tt11"], [2, null, "tt12"], [3, null, null]]);
    expect((await eps(1, 2)).map((e) => [e.imdbRating, e.imdbId])).toEqual([[5, "tt555"], [5, "tt555"]]);
    expect((await season(1, 1)).ratingsFetchedAt).toBeInstanceOf(Date);
    expect((await season(1, 2)).ratingsFetchedAt).toBeNull();
  });
  it("an empty answer keeps the ratings (and stamps the season)", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-30)] });
    await db.update(showEpisodes).set({ imdbRating: 5 }).where(eq(showEpisodes.showId, 1));
    await storeSeasonRatings(db, 1, 1, []);
    expect((await eps(1, 1))[0].imdbRating).toBe(5);
    expect((await season(1, 1)).ratingsFetchedAt).toBeInstanceOf(Date);
  });
  it("a TMDB season refresh keeps the ratings (the episode upsert leaves them alone)", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-30), day(-23)] });
    await storeSeasonRatings(db, 1, 1, [entry(1, "Ep 1x1", day(-30), 8.1, "tt11")]);
    await seedSeasons(db, 1, { 1: [day(-30), day(-23)] }); // same episodes again
    expect((await eps(1, 1)).map((e) => e.imdbRating)).toEqual([8.1, null]);
    expect((await season(1, 1)).ratingsFetchedAt).toBeInstanceOf(Date);
  });
  it("matches by evidence, not by number: numbering shifted by one still lands on the right episodes", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-30), day(-23), day(-16)] });
    // IMDb counts a special as episode 1: its numbers are one higher, the dates are the same
    const r = await storeSeasonRatings(db, 1, 1, [entry(2, "x", day(-30), 7.5), entry(3, "y", day(-23), 8.5), entry(4, "z", day(-16), 9.5)]);
    expect(r.matched).toBe(3);
    expect((await eps(1, 1)).map((e) => e.imdbRating)).toEqual([7.5, 8.5, 9.5]);
  });
  it("SpongeBob S1: 20 combined IMDb entries vs 41 TMDB segments → nothing matches, old (number-matched) ratings are cleared, 30-day back-off", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    const dates = Array.from({ length: 41 }, (_, i) => day(-4000 + Math.floor(i / 2)));
    await seedSeasons(db, 1, { 1: dates });
    await db.update(showEpisodes).set({ imdbRating: 8, imdbId: "tt555" }).where(eq(showEpisodes.showId, 1));
    const combined = Array.from({ length: 20 }, (_, i) => entry(i + 1, `Seg A${i}/Seg B${i}/Seg C${i}`, day(-4000 + i * 2), 8.1));
    const now = new Date();
    const r = await storeSeasonRatings(db, 1, 1, combined, now);
    expect(r).toMatchObject({ tmdb: 41, omdb: 20, matched: 0, rated: 0 });
    expect((await eps(1, 1)).filter((e) => e.imdbRating !== null || e.imdbId !== null)).toEqual([]);
    // an old season (90-day cadence) stamped 60 days back: due in 30 days
    expect(seasonDue({ showId: 1, imdbId: "tt1000001", season: 1, tracked: false, latestAired: dates[40], fetchedAt: (await season(1, 1)).ratingsFetchedAt }, today, new Date(now.getTime() + 29 * 86_400_000))).toBe(false);
    expect(seasonDue({ showId: 1, imdbId: "tt1000001", season: 1, tracked: false, latestAired: dates[40], fetchedAt: (await season(1, 1)).ratingsFetchedAt }, today, new Date(now.getTime() + 31 * 86_400_000))).toBe(true);
  });
  it("a season airing now with no match is pushed 30 days too (a future stamp), not read daily", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-3), day(-2)] });
    const now = new Date();
    await storeSeasonRatings(db, 1, 1, [entry(1, "Nope", day(-500)), entry(2, "Nada", day(-499))], now); // a wrong IMDb id: another show's season
    const at = (await season(1, 1)).ratingsFetchedAt!;
    const c = { showId: 1, imdbId: "tt1000001", season: 1, tracked: false, latestAired: day(-2), fetchedAt: at };
    expect(seasonDue(c, today, new Date(now.getTime() + 29 * 86_400_000))).toBe(false);
    expect(seasonDue(c, today, new Date(now.getTime() + 31 * 86_400_000))).toBe(true);
  });
});

describe("loadCandidates", () => {
  it("cached seasons 1+ of shows with an IMDb id; latest aired date ignores future episodes; tracked flag", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await mkShow(db, 2, { imdbId: null });
    await mkShow(db, 3, { imdbId: "tt1000003" });
    await seedSeasons(db, 1, { 0: [day(-300)], 1: [day(-30), day(-23)], 2: [day(-2), day(5)] });
    await seedSeasons(db, 2, { 1: [day(-30)] });
    await seedSeasons(db, 3, { 1: [day(10)] });
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 3, status: "want_to_watch" });
    const c = (await loadCandidates(db)).sort((x, y) => x.showId - y.showId || x.season - y.season);
    expect(c.map((x) => [x.showId, x.imdbId, x.season, x.tracked, x.latestAired, x.fetchedAt])).toEqual([
      [1, "tt1000001", 1, false, day(-23), null],
      [1, "tt1000001", 2, false, day(-2), null],
      [3, "tt1000003", 1, true, null, null],
    ]);
  });
});

describe("loadCandidates: bad ids", () => {
  it("a malformed shows.imdb_id is left out, so no request is spent on it", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await mkShow(db, 2, { imdbId: "nm0000123" });
    await mkShow(db, 3, { imdbId: "tt12" });
    await mkShow(db, 4, { imdbId: "tt1234567; drop" });
    for (const id of [1, 2, 3, 4]) await seedSeasons(db, id, { 1: [day(-30)] });
    expect((await loadCandidates(db)).map((c) => c.showId)).toEqual([1]);
  });
});

describe("runOmdbSync", () => {
  async function seedWorld() {
    await mkShow(db, 1, { imdbId: "tt1000001" }); // tracked, one fresh season
    await mkShow(db, 2, { imdbId: "tt1000002" }); // untracked, old seasons
    await mkShow(db, 3, { imdbId: "tt1000003" }); // nothing aired
    await seedSeasons(db, 1, { 1: [day(-5), day(-12)] });
    await seedSeasons(db, 2, { 1: [day(-900), day(-893)], 2: [day(-400), day(-393)] });
    await seedSeasons(db, 3, { 1: [day(20)] });
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 1, status: "watching" });
  }

  it("without a key: logs and does nothing", async () => {
    await seedWorld();
    const f = fakeOmdb();
    const log = vi.fn();
    const s = await runOmdbSync(db, { apiKey: undefined, deadline: farFuture, fetchSeason: f, log });
    expect(s).toMatchObject({ calls: 0, stop: "no_key" });
    expect(log).toHaveBeenCalledWith("OMDB_API_KEY not set; skipping");
    expect(f).not.toHaveBeenCalled();
    expect(await counter()).toBeUndefined();
    expect((await season(1, 1)).ratingsFetchedAt).toBeNull();
  });

  it("reads due seasons, tracked show first, skips seasons with nothing aired; ratings land on the episodes", async () => {
    await seedWorld();
    const f = fakeOmdb({ "tt1000001/1": ok(1, 8.4, 9.0), "tt1000002/1": ok(1, null, null) });
    const s = await run(f);
    expect(f.calls).toEqual(["tt1000001/1", "tt1000002/1", "tt1000002/2"]);
    expect(s).toEqual({ calls: 3, seasons: 3, rated: 2, notFound: 0, rejected: 0, errors: 0, noMatch: 0, stop: "done" });
    expect((await eps(1, 1)).map((e) => [e.episodeNumber, e.imdbRating, e.imdbId])).toEqual([[1, 8.4, "tt900001"], [2, 9, "tt900002"]]);
    expect((await eps(2, 1)).map((e) => e.imdbRating)).toEqual([null, null]);
    expect((await season(1, 1)).ratingsFetchedAt).toBeInstanceOf(Date);
    expect((await season(3, 1)).ratingsFetchedAt).toBeNull();
    expect(await counter()).toEqual({ date: utc, count: 3 });
  });

  it("a second run right after does nothing; a fresh season is read again a day later, the old ones are not", async () => {
    await seedWorld();
    await run(fakeOmdb());
    const again = fakeOmdb();
    expect(await run(again)).toMatchObject({ calls: 0, stop: "done" });
    const tomorrow = new Date(Date.now() + 26 * 3_600_000);
    const f = fakeOmdb();
    await run(f, { now: tomorrow });
    expect(f.calls).toEqual(["tt1000001/1"]); // aired 5 days before today: daily; the 400- and 900-day-old ones wait 90 days
  });

  it("OMDb says 'not found': the season is stamped (not asked again today) and nothing is cleared", async () => {
    await seedWorld();
    await db.update(showEpisodes).set({ imdbRating: 7 }).where(eq(showEpisodes.showId, 1));
    const f = fakeOmdb({ "tt1000001/1": { kind: "not_found" } });
    const s = await run(f);
    expect(s).toMatchObject({ notFound: 1, seasons: 2 });
    expect((await season(1, 1)).ratingsFetchedAt).toBeInstanceOf(Date);
    expect((await eps(1, 1)).map((e) => e.imdbRating)).toEqual([7, 7]);
  });

  it("'Request limit reached!': stops at once, nothing stamped for it, and today's counter is spent", async () => {
    await seedWorld();
    const f = fakeOmdb({ "tt1000001/1": { kind: "limit" } });
    const s = await run(f);
    expect(s).toMatchObject({ calls: 1, stop: "limit", seasons: 0 });
    expect(f.calls).toEqual(["tt1000001/1"]);
    expect((await season(1, 1)).ratingsFetchedAt).toBeNull();
    expect(await counter()).toEqual({ date: utc, count: OMDB_DAILY_CAP });
    const later = fakeOmdb();
    expect(await run(later)).toMatchObject({ calls: 0, stop: "cap" });
    expect(later).not.toHaveBeenCalled();
  });

  it("a refused key stops the run", async () => {
    await seedWorld();
    expect(await run(fakeOmdb({ "tt1000001/1": { kind: "key" } }))).toMatchObject({ calls: 1, stop: "key" });
  });

  it("failed requests are skipped and retried next run; five in a row end the run", async () => {
    await seedWorld();
    const f = fakeOmdb({ "tt1000001/1": { kind: "error", message: "HTTP 503" } });
    const s = await run(f);
    expect(s).toMatchObject({ calls: 3, errors: 1, seasons: 2, stop: "done" });
    expect((await season(1, 1)).ratingsFetchedAt).toBeNull(); // still due
    await db.delete(showSeasons);
    await db.delete(showEpisodes);
    for (let id = 10; id < 18; id++) {
      await mkShow(db, id, { imdbId: `tt20000${id}` });
      await seedSeasons(db, id, { 1: [day(-5)] });
    }
    const down = vi.fn(async (): Promise<OmdbSeasonResult> => ({ kind: "error", message: "HTTP 500" }));
    expect(await runOmdbSync(db, { apiKey: "KEY", deadline: farFuture, fetchSeason: down })).toMatchObject({ calls: 5, errors: 5, stop: "errors" });
  });

  it("the daily cap: stops gracefully when the day's counter is spent; a new day starts again", async () => {
    await seedWorld();
    await db.insert(syncState).values({ key: OMDB_COUNTER_KEY, value: { date: utc, count: OMDB_DAILY_CAP - 1 } });
    const f = fakeOmdb();
    const s = await run(f);
    expect(f.calls).toHaveLength(1);
    expect(s).toMatchObject({ calls: 1, stop: "cap" });
    expect(await counter()).toEqual({ date: utc, count: OMDB_DAILY_CAP });
    await db.update(syncState).set({ value: { date: "2020-01-01", count: OMDB_DAILY_CAP } }).where(eq(syncState.key, OMDB_COUNTER_KEY));
    const g = fakeOmdb();
    expect(await run(g)).toMatchObject({ calls: 2, stop: "done" }); // the first one was stamped above; the other two are read
    expect(await counter()).toEqual({ date: utc, count: 2 });
  });

  it("--max and the deadline stop the run early", async () => {
    await seedWorld();
    const f = fakeOmdb();
    expect(await run(f, { maxCalls: 2 })).toMatchObject({ calls: 2, seasons: 2 });
    expect(await run(fakeOmdb(), { deadline: Date.now() - 1 })).toMatchObject({ calls: 0, stop: "deadline" });
  });

  it("tracked shows are served before untracked ones when the budget is short", async () => {
    await seedWorld();
    const f = fakeOmdb();
    await run(f, { maxCalls: 1 });
    expect(f.calls).toEqual(["tt1000001/1"]);
  });

  it("HTTP-200 'no' answers (rejected) don't block the queue: the season is pushed back about a day, the run goes on, even after many", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    for (let id = 10; id < 18; id++) {
      await mkShow(db, id, { imdbId: `tt20000${id}` });
      await seedSeasons(db, id, { 1: [day(-5)] });
    }
    await seedSeasons(db, 1, { 1: [day(-5)] });
    const answers: Record<string, OmdbSeasonResult> = {};
    for (let id = 10; id < 18; id++) answers[`tt20000${id}/1`] = { kind: "rejected", message: "Error getting data." };
    const f = fakeOmdb(answers);
    const s = await run(f);
    expect(s).toMatchObject({ calls: 9, rejected: 8, errors: 0, stop: "done" }); // the good one first (queue order), then eight rejected in a row: the run goes on
    const at = (await season(10, 1)).ratingsFetchedAt!;
    expect(at).toBeInstanceOf(Date);
    expect(await run(fakeOmdb())).toMatchObject({ calls: 0 }); // not again today
    const tomorrow = new Date(Date.now() + 26 * 3_600_000);
    const g = fakeOmdb();
    await run(g, { now: tomorrow });
    expect(g.calls).toContain("tt2000010/1"); // but tomorrow
  });

  it("a rejected season with a long cadence (90 days) is retried tomorrow, not in 90 days", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-900)] });
    await run(fakeOmdb({ "tt1000001/1": { kind: "rejected", message: "Error getting data." } }));
    const g = fakeOmdb();
    await run(g, { now: new Date(Date.now() + 26 * 3_600_000) });
    expect(g.calls).toEqual(["tt1000001/1"]);
  });

  it("a wrong IMDb id (nothing matches): ratings cleared, logged, not read again for 30 days", async () => {
    await mkShow(db, 1, { imdbId: "tt1000001" });
    await seedSeasons(db, 1, { 1: [day(-5), day(-4)] });
    await db.update(showEpisodes).set({ imdbRating: 7, imdbId: "tt555" }).where(eq(showEpisodes.showId, 1));
    const log = vi.fn();
    const f = fakeOmdb({ "tt1000001/1": { kind: "ok", episodes: [entry(1, "Other show", day(-900)), entry(2, "Other show 2", day(-893))] } });
    const s = await runOmdbSync(db, { apiKey: "KEY", deadline: farFuture, fetchSeason: f, log });
    expect(s).toMatchObject({ seasons: 1, noMatch: 1, rated: 0 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("season 1: matched 0/2 episodes"));
    expect((await eps(1, 1)).map((e) => e.imdbRating)).toEqual([null, null]);
    const g = fakeOmdb();
    await run(g, { now: new Date(Date.now() + 10 * 86_400_000) });
    expect(g.calls).toEqual([]);
    await run(g, { now: new Date(Date.now() + 45 * 86_400_000) }); // 30 days (+ the weekly cadence the season has by then)
    expect(g.calls).toEqual(["tt1000001/1"]);
  });
});
