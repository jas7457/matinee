import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { readShowSeasons } from "../sync/tv-seasons";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { addDays, todayUS } from "./format";
import { setTitleNotifyMode } from "./notification-prefs";
import { applyEpisode, applySeason, toTrackingData, type EpisodeUI, type Tracking } from "./tv-ui";
import { clearShowProgress, getContinueWatching, getProgressLines, getSeasonUI, getShowNotifyMode, getTrackingData, watchedEpisodeCount } from "./tv-ui-queries";
import { getShowProgress, markEpisode, markSeason, rateSeason } from "./tv-watch";
import { reviewEpisode, reviewSeason, rateEpisode } from "./tv-reviews";

const { userEpisodeRatings, userSeasonReviews, userSettings, friendships, userTitles, userEpisodeWatches, userSeasonRatings, showEpisodes, showSeasons, titleNotify, shows } = schema;
const today = todayUS();
const day = (n: number) => addDays(today, n);

let db: SyncDb;
// The cache is filled by the seeding below; tests never reach TMDB.
const deps = { getSeasons: (d: never, id: number) => readShowSeasons(d, id) };
const mark = (user: string, season: number, episode: number, over: Record<string, unknown> = {}) => markEpisode(db as never, user, { showId: 1, season, episode, watched: true, ...over }, deps as never);
const setShelf = (user: string, showId: number, status: "want_to_watch" | "watching" | "watched" | "stopped", at = new Date()) =>
  db.insert(userTitles).values({ userId: user, mediaType: "tv", tmdbId: showId, status, addedAt: at, statusChangedAt: at, watchedAt: status === "watched" ? at : null }).onConflictDoUpdate({ target: [userTitles.userId, userTitles.mediaType, userTitles.tmdbId], set: { status } });

beforeAll(async () => {
  db = await makeDb("tv-ui-queries");
});
beforeEach(async () => {
  for (const t of [userEpisodeRatings, userSeasonReviews, friendships, userSettings, userEpisodeWatches, userSeasonRatings, titleNotify, userTitles, showEpisodes, showSeasons, shows, schema.user]) await db.delete(t);
  await mkUser(db, "a");
  await mkUser(db, "b");
  await mkShow(db, 1);
  await mkShow(db, 2, { status: "Ended" });
  // Show 1: specials 1 aired; S1 four aired; S2 three aired + one next week. Show 2: S1 three aired.
  await seedSeasons(db, 1, { 0: [day(-400)], 1: [day(-100), day(-93), day(-86), day(-79)], 2: [day(-20), day(-13), day(-6), day(7)] });
  await seedSeasons(db, 2, { 1: [day(-100), day(-93), day(-86)] });
});

describe("what the show page sends to the browser", () => {
  it("signed out: the same seasons with nothing watched, no shelf", async () => {
    const d = await getTrackingData(db as never, null, 1);
    expect(d).toMatchObject({ showId: 1, shelf: null, hasEpisodes: true, aired: 7, watched: 0, started: false, assumed: false, upNext: { season: 1, episode: 1 } });
    expect(d.seasons.map((s) => [s.season, s.aired, s.total, s.watched])).toEqual([[1, 4, 4, 0], [2, 3, 4, 0]]);
    expect(d.specials).toMatchObject({ season: 0, aired: 1 });
    expect(d.nextDrop).toMatchObject({ season: 2, date: day(7), kind: "episode" });
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });
  it("signed in: the user's own watches, shelf and ratings only", async () => {
    await mark("a", 1, 2, { includeEarlier: true });
    await mark("b", 2, 1);
    await rateSeason(db as never, "a", { showId: 1, season: 1, rating: 14 }, deps as never);
    const a = await getTrackingData(db as never, "a", 1);
    expect(a).toMatchObject({ shelf: "watching", watched: 2, started: true, upNext: { season: 1, episode: 3 } });
    expect(a.seasons[0]).toMatchObject({ watched: 2, pct: 50, rating: 14 });
    const b = await getTrackingData(db as never, "b", 1);
    expect(b.seasons[1]).toMatchObject({ watched: 1, rating: null });
    expect(b.seasons[0].watched).toBe(0);
  });
  it("a Watched show without episode watches reads as everything watched, episodes included", async () => {
    await setShelf("a", 1, "watched");
    const d = await getTrackingData(db as never, "a", 1);
    expect(d).toMatchObject({ assumed: true, watched: 7, complete: true, started: true, upNext: null });
    const s1 = await getSeasonUI(db as never, "a", 1, 1);
    expect(s1.every((e) => e.watched)).toBe(true);
    // The unaired episode of S2 is not watched; specials never are.
    const s2 = await getSeasonUI(db as never, "a", 1, 2);
    expect(s2.map((e) => e.watched)).toEqual([true, true, true, false]);
    expect((await getSeasonUI(db as never, "a", 1, 0)).map((e) => e.watched)).toEqual([false]);
    // Not for somebody else, nor once there are real watches.
    expect((await getSeasonUI(db as never, "b", 1, 1)).every((e) => !e.watched)).toBe(true);
    await mark("a", 1, 1);
    expect((await getTrackingData(db as never, "a", 1)).assumed).toBe(false);
  });
  it("episodes of one season carry the user's check-offs and what has aired", async () => {
    await mark("a", 2, 2);
    const eps = await getSeasonUI(db as never, "a", 1, 2);
    expect(eps.map((e) => [e.episode, e.watched, e.aired])).toEqual([[1, false, true], [2, true, true], [3, false, true], [4, false, false]]);
    expect(eps[0]).toMatchObject({ name: "Ep 2x1", runtime: 45 });
    expect((await getSeasonUI(db as never, null, 1, 2)).some((e) => e.watched)).toBe(false);
    expect(await getSeasonUI(db as never, "a", 1, 9)).toEqual([]);
  });
  it("counts the user's watches and reads the notification mode", async () => {
    expect(await watchedEpisodeCount(db as never, "a", 1)).toBe(0);
    await mark("a", 1, 3, { includeEarlier: true });
    await mark("a", 0, 1);
    expect(await watchedEpisodeCount(db as never, "a", 1)).toBe(4);
    expect(await watchedEpisodeCount(db as never, "b", 1)).toBe(0);
    expect(await getShowNotifyMode(db as never, "a", 1)).toBeNull();
    await setTitleNotifyMode(db as never, "a", 1, "seasons");
    expect(await getShowNotifyMode(db as never, "a", 1)).toBe("seasons");
    expect(await getShowNotifyMode(db as never, "b", 1)).toBeNull();
  });
});

describe("optimistic updates agree with the server", () => {
  /** The browser's guess, then the server's truth, for the same sequence of taps. */
  async function agree(user: string, openSeasons: number[], steps: ((t: Tracking) => Tracking)[], serverSteps: (() => Promise<unknown>)[]) {
    const episodes: Tracking["episodes"] = {};
    for (const s of openSeasons) episodes[s] = (await getSeasonUI(db as never, user, 1, s)) as EpisodeUI[];
    let t: Tracking = { data: await getTrackingData(db as never, user, 1), episodes };
    for (const f of steps) t = f(t);
    for (const f of serverSteps) await f();
    const server = toTrackingData(await getShowProgress(db as never, user, 1));
    return { guess: t.data, server };
  }
  const nums = (d: ReturnType<typeof toTrackingData>) => ({ watched: d.watched, aired: d.aired, complete: d.complete, seasons: d.seasons.map((s) => [s.watched, s.pct, s.complete]) });

  it("one episode", async () => {
    const { guess, server } = await agree("a", [1], [(t) => applyEpisode(t, { season: 1, episode: 2, watched: true })], [() => mark("a", 1, 2)]);
    expect(nums(guess)).toEqual(nums(server));
  });
  it("an episode with the earlier ones, across seasons", async () => {
    const { guess, server } = await agree("a", [2], [(t) => applyEpisode(t, { season: 2, episode: 2, watched: true, includeEarlier: true })], [() => mark("a", 2, 2, { includeEarlier: true })]);
    expect(nums(guess)).toEqual(nums(server));
    expect(server.watched).toBe(6);
  });
  it("a whole season, then one episode of it unchecked", async () => {
    const { guess, server } = await agree(
      "a",
      [1],
      [(t) => applySeason(t, { season: 1, watched: true }), (t) => applyEpisode(t, { season: 1, episode: 3, watched: false })],
      [() => markSeason(db as never, "a", { showId: 1, season: 1, watched: true }, deps as never), () => mark("a", 1, 3, { watched: false })],
    );
    expect(nums(guess)).toEqual(nums(server));
    expect(server.seasons[0]).toMatchObject({ watched: 3, complete: false });
  });
  it("the server's answer (reconcile) is what the action returns after a change", async () => {
    const r = await mark("a", 1, 1);
    expect(r).toMatchObject({ changed: 1, shelf: "watching", shelfChanged: true });
    const server = toTrackingData(await getShowProgress(db as never, "a", 1));
    expect(server).toMatchObject({ shelf: "watching", watched: 1, upNext: { season: 1, episode: 2 } });
  });
});

describe("clearShowProgress (the remove flow's “Also clear your episode progress?”)", () => {
  const watches = async (user: string, show = 1) => (await db.select().from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, user), eq(userEpisodeWatches.showId, show)))).length;

  it("deletes the user's watches and season ratings of that show only", async () => {
    await mark("a", 1, 4, { includeEarlier: true });
    await markEpisode(db as never, "a", { showId: 2, season: 1, episode: 1, watched: true }, deps as never);
    await rateSeason(db as never, "a", { showId: 1, season: 1, rating: 12 }, deps as never);
    await rateSeason(db as never, "a", { showId: 2, season: 1, rating: 8 }, deps as never);
    await mark("b", 1, 1);
    await rateSeason(db as never, "b", { showId: 1, season: 1, rating: 20 }, deps as never);
    expect(await clearShowProgress(db as never, "a", { showId: 1 })).toEqual({ watches: 4, ratings: 1, episodeRatings: 0, reviews: 0 });
    expect(await watches("a")).toBe(0);
    expect(await watches("a", 2)).toBe(1);
    expect(await watches("b")).toBe(1);
    const ratings = await db.select().from(userSeasonRatings);
    expect(ratings.map((r) => [r.userId, r.showId, r.rating]).sort()).toEqual([["a", 2, 8], ["b", 1, 20]]);
    // The shelf row is the remove action's business, not this one's.
    expect(await db.select().from(userTitles).where(and(eq(userTitles.userId, "a"), eq(userTitles.tmdbId, 1)))).toHaveLength(1);
  });
  it("also clears the user's episode ratings and reviews and season reviews of that show (and only theirs, only that show)", async () => {
    await mark("a", 1, 2, { includeEarlier: true });
    await rateEpisode(db as never, "a", { showId: 1, season: 1, episode: 1, rating: 16 }, deps as never);
    await reviewEpisode(db as never, "a", { showId: 1, season: 1, episode: 2, text: "Ep review", visibility: "public" }, deps as never);
    await reviewSeason(db as never, "a", { showId: 1, season: 1, text: "Season review" }, deps as never);
    await reviewEpisode(db as never, "a", { showId: 2, season: 1, episode: 1, text: "Other show" }, deps as never);
    await rateEpisode(db as never, "b", { showId: 1, season: 1, episode: 1, rating: 8 }, deps as never);
    expect(await clearShowProgress(db as never, "a", { showId: 1 })).toEqual({ watches: 2, ratings: 0, episodeRatings: 1, reviews: 2 });
    const left = await db.select().from(userEpisodeRatings);
    expect(left.map((r) => [r.userId, r.showId]).sort()).toEqual([["a", 2], ["b", 1]]);
    expect(await db.select().from(userSeasonReviews)).toHaveLength(0);
    expect(await clearShowProgress(db as never, "a", { showId: 1 })).toEqual({ watches: 0, ratings: 0, episodeRatings: 0, reviews: 0 });
  });
  it("is idempotent, and the show is the only input (a smuggled userId is dropped)", async () => {
    await mark("a", 1, 1);
    await mark("b", 1, 1);
    expect(await clearShowProgress(db as never, "a", { showId: 1, userId: "b" })).toEqual({ watches: 1, ratings: 0, episodeRatings: 0, reviews: 0 });
    expect(await clearShowProgress(db as never, "a", { showId: 1 })).toEqual({ watches: 0, ratings: 0, episodeRatings: 0, reviews: 0 });
    expect(await watches("b")).toBe(1);
  });
  it("refuses bad input", async () => {
    for (const bad of [null, {}, { showId: "1" }, { showId: 0 }, { showId: -3 }, { showId: 1.5 }]) await expect(clearShowProgress(db as never, "a", bad)).rejects.toThrow();
  });
});

describe("Library: progress lines and Continue watching", () => {
  it("a line per show with cached episodes: the season you are in and how far", async () => {
    await mark("a", 1, 4, { includeEarlier: true });
    await mark("a", 2, 1);
    const lines = await getProgressLines(db as never, "a", [1, 2, 99]);
    expect(lines.get(1)).toMatchObject({ season: 2, watched: 1, aired: 3, totalAired: 7, totalWatched: 5, pct: 71, complete: false });
    expect(lines.get(2)).toMatchObject({ season: 1, watched: 0, aired: 3, totalWatched: 0, pct: 0 });
    expect(lines.has(99)).toBe(false);
    expect((await getProgressLines(db as never, "b", [1])).get(1)).toMatchObject({ totalWatched: 0 });
    expect((await getProgressLines(db as never, "a", [])).size).toBe(0);
  });
  it("a finished show's line says so", async () => {
    await markSeason(db as never, "a", { showId: 2, season: 1, watched: true }, deps as never);
    expect((await getProgressLines(db as never, "a", [2])).get(2)).toMatchObject({ complete: true, pct: 100, season: 1, watched: 3 });
  });
  it("Continue watching: Watching shows with an episode waiting, with their progress, only the user's own", async () => {
    await mark("a", 1, 2);
    await mark("b", 2, 1);
    const items = await getContinueWatching(db as never, "a", 12);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ showId: 1, name: "Show 1", season: 1, episode: 3, episodeName: "Ep 1x3", behind: 5, watched: 1, aired: 7, pct: 14 });
    expect(JSON.parse(JSON.stringify(items))).toEqual(items);
    expect(await getContinueWatching(db as never, "nobody", 12)).toEqual([]);
  });
  it("a caught-up show leaves Continue watching", async () => {
    await markSeason(db as never, "a", { showId: 2, season: 1, watched: true }, deps as never);
    expect(await getContinueWatching(db as never, "a", 12)).toEqual([]);
  });
});

describe("ratings and reviews on the show page", () => {
  beforeEach(async () => {
    await mkUser(db, "c");
    for (const u of ["a", "b", "c"]) await db.insert(userSettings).values({ userId: u, handle: `h_${u}`, services: [] });
    await db.insert(friendships).values([{ requesterId: "a", addresseeId: "b", status: "accepted" }, { requesterId: "a", addresseeId: "c", status: "accepted" }]);
  });
  it("episodes carry my rating / review and how many reviews I may read; signed out sees neither", async () => {
    await rateEpisode(db as never, "a", { showId: 1, season: 1, episode: 1, rating: 16 }, deps as never);
    await reviewEpisode(db as never, "b", { showId: 1, season: 1, episode: 1, text: "b says", visibility: "friends" }, deps as never);
    await reviewEpisode(db as never, "c", { showId: 1, season: 1, episode: 1, text: "c says", visibility: "private" }, deps as never);
    const eps = await getSeasonUI(db as never, "a", 1, 1);
    expect(eps[0]).toMatchObject({ episode: 1, watched: true, rating: 16, review: null, reviews: { total: 1, friends: 1 } });
    expect(eps[1]).toMatchObject({ rating: null, reviews: null });
    const out = await getSeasonUI(db as never, null, 1, 1);
    expect(out[0]).toMatchObject({ rating: null, review: null, reviews: null });
  });
  it("seasons carry my review, the friends' average (2+ friends) and the review count", async () => {
    await rateSeason(db as never, "b", { showId: 1, season: 1, rating: 18 }, deps as never);
    expect((await getTrackingData(db as never, "a", 1)).seasons[0].friendAvg).toBeNull();
    await rateSeason(db as never, "c", { showId: 1, season: 1, rating: 14 }, deps as never);
    await reviewSeason(db as never, "b", { showId: 1, season: 1, text: "b season", visibility: "friends" }, deps as never);
    await reviewSeason(db as never, "a", { showId: 1, season: 1, text: "mine", visibility: "private" }, deps as never);
    const d = await getTrackingData(db as never, "a", 1);
    expect(d.seasons[0]).toMatchObject({ friendAvg: { stars: 4, count: 2 }, review: "mine", reviewVisibility: "private", reviews: { total: 1, friends: 1 } });
    expect(d.seasons[1]).toMatchObject({ friendAvg: null, review: null, reviews: null });
    const out = await getTrackingData(db as never, null, 1);
    expect(out.seasons[0].friendAvg).toBeUndefined();
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });
});

describe("IMDb episode ratings (OMDb) reach the page data", () => {
  it("episodes carry rating + id; seasons carry the average only when half of the aired episodes are rated", async () => {
    await seedSeasons(db, 1, { 1: [day(-30), day(-23), day(-16), day(-9)], 2: [day(-6), day(-1), day(8)] });
    const rate = (season: number, episode: number, imdbRating: number | null, imdbId: string | null) =>
      db.update(showEpisodes).set({ imdbRating, imdbId }).where(and(eq(showEpisodes.showId, 1), eq(showEpisodes.seasonNumber, season), eq(showEpisodes.episodeNumber, episode)));
    await rate(1, 1, 8.7, "tt11");
    await rate(1, 2, 8.4, "tt12");
    await rate(1, 3, 9.1, null);
    await rate(2, 1, 7.5, "tt21"); // 1 of 2 aired (the third hasn't aired): enough
    const d = await getTrackingData(db as never, null, 1);
    expect(d.seasons.map((s) => [s.season, s.imdbAvg])).toEqual([[1, 8.7], [2, 7.5]]);
    await rate(2, 1, null, null);
    expect((await getTrackingData(db as never, null, 1)).seasons.map((s) => s.imdbAvg)).toEqual([8.7, null]);
    await rate(1, 1, null, null);
    await rate(1, 2, null, null);
    expect((await getTrackingData(db as never, null, 1)).seasons[0].imdbAvg).toBeNull(); // 1 of 4 rated
    const eps = await getSeasonUI(db as never, null, 1, 1);
    expect(eps.map((e) => [e.episode, e.imdbRating, e.imdbId])).toEqual([[1, null, null], [2, null, null], [3, 9.1, null], [4, null, null]]);
  });
});
