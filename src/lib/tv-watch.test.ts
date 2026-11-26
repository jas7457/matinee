import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { readShowSeasons } from "../sync/tv-seasons";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { addDays, todayUS } from "./format";
import { setNotificationPref, setTitleNotifyMode } from "./notification-prefs";
import { getSeasonEpisodes, getShowProgress, getTvSchedule, getUpNext, markEpisode, markSeason, rateSeason, TvError } from "./tv-watch";

const { userTitles, userEpisodeWatches, userSeasonRatings, showEpisodes, showSeasons, titleNotify, notificationPrefs, shows } = schema;
const today = todayUS();
const day = (n: number) => addDays(today, n);

let db: SyncDb;
const deps = { getSeasons: (d: never, id: number) => readShowSeasons(d, id) };
const mark = (user: string, season: number, episode: number, over: Record<string, unknown> = {}) => markEpisode(db as never, user, { showId: 1, season, episode, watched: true, ...over }, deps as never);
const watchesOf = async (user: string, showId = 1) =>
  (await db.select().from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, user), eq(userEpisodeWatches.showId, showId)))).map((w) => `${w.seasonNumber}x${w.episodeNumber}`).sort();
const shelfOf = async (user: string, showId = 1) => (await db.select().from(userTitles).where(and(eq(userTitles.userId, user), eq(userTitles.tmdbId, showId))))[0]?.status ?? null;
const setShelf = (user: string, showId: number, status: "want_to_watch" | "watching" | "watched" | "stopped", at = new Date()) =>
  db.insert(userTitles).values({ userId: user, mediaType: "tv", tmdbId: showId, status, addedAt: at, statusChangedAt: at, watchedAt: status === "watched" ? at : null }).onConflictDoUpdate({ target: [userTitles.userId, userTitles.mediaType, userTitles.tmdbId], set: { status, statusChangedAt: at } });

beforeAll(async () => {
  db = await makeDb("tv-watch");
});
beforeEach(async () => {
  for (const t of [userEpisodeWatches, userSeasonRatings, titleNotify, notificationPrefs, userTitles, showEpisodes, showSeasons, shows, schema.user]) await db.delete(t);
  await mkUser(db, "a");
  await mkUser(db, "b");
  await mkShow(db, 1); // Returning
  await mkShow(db, 2, { status: "Ended" });
  // Show 1: S1 four aired, S2 three aired + one next week, specials one aired. Show 2 (ended): S1 three aired.
  await seedSeasons(db, 1, { 0: [day(-400)], 1: [day(-100), day(-93), day(-86), day(-79)], 2: [day(-20), day(-13), day(-6), day(7)] });
  await seedSeasons(db, 2, { 1: [day(-100), day(-93), day(-86)] });
});

describe("markEpisode", () => {
  it("marks one aired episode and puts the show on Watching (creating the row)", async () => {
    const r = await mark("a", 1, 2);
    expect(r).toMatchObject({ changed: 1, shelf: "watching", shelfChanged: true });
    expect(await watchesOf("a")).toEqual(["1x2"]);
    const [row] = await db.select().from(userTitles).where(eq(userTitles.userId, "a"));
    expect(row).toMatchObject({ mediaType: "tv", tmdbId: 1, status: "watching" });
  });

  it("is idempotent, and re-marking never moves a shelf the user chose", async () => {
    await mark("a", 1, 1);
    await setShelf("a", 1, "want_to_watch");
    expect(await mark("a", 1, 1)).toMatchObject({ changed: 0, shelf: "want_to_watch", shelfChanged: false });
    expect(await shelfOf("a")).toBe("want_to_watch");
  });

  it("includeEarlier marks every earlier aired episode, earlier seasons included, but not later or unaired ones", async () => {
    const r = await mark("a", 2, 2, { includeEarlier: true });
    expect(r.changed).toBe(6);
    expect(await watchesOf("a")).toEqual(["1x1", "1x2", "1x3", "1x4", "2x1", "2x2"]);
    // Without it only the one episode.
    await mark("b", 2, 2);
    expect(await watchesOf("b")).toEqual(["2x2"]);
  });

  it("includeEarlier on a special marks only specials; specials never move the shelf", async () => {
    await mark("a", 0, 1, { includeEarlier: true });
    expect(await watchesOf("a")).toEqual(["0x1"]);
    expect(await shelfOf("a")).toBeNull();
  });

  it("only aired, known episodes can be marked", async () => {
    await expect(mark("a", 2, 4)).rejects.toThrow(TvError);
    await expect(mark("a", 2, 4)).rejects.toThrow(/hasn’t aired/);
    await expect(mark("a", 9, 9)).rejects.toThrow(/couldn’t find/);
    await expect(mark("a", 1, 1, { includeEarlier: "yes" })).rejects.toThrow(); // zod
    expect(await watchesOf("a")).toEqual([]);
  });

  it("unmarking removes just that episode; includeEarlier is ignored; a Watched show that is no longer complete goes back to Watching", async () => {
    await mark("a", 1, 3, { includeEarlier: true });
    await setShelf("a", 1, "watched");
    const r = await mark("a", 1, 2, { watched: false, includeEarlier: true });
    expect(r).toMatchObject({ changed: 1, shelf: "watching", shelfChanged: true });
    expect(await watchesOf("a")).toEqual(["1x1", "1x3"]);
    expect(await mark("a", 1, 2, { watched: false })).toMatchObject({ changed: 0, shelfChanged: false });
  });

  it("Stopped + an explicit mark = Watching", async () => {
    await setShelf("a", 1, "stopped");
    expect(await mark("a", 1, 1)).toMatchObject({ shelf: "watching", shelfChanged: true });
  });

  it("an ended show becomes Watched when every aired episode is watched, and returning shows don't", async () => {
    const m2 = (e: number, over = {}) => markEpisode(db as never, "a", { showId: 2, season: 1, episode: e, watched: true, ...over }, deps as never);
    expect((await m2(1)).shelf).toBe("watching");
    expect((await m2(3, { includeEarlier: true })).shelf).toBe("watched");
    expect(await shelfOf("a", 2)).toBe("watched");
    const [row] = await db.select().from(userTitles).where(eq(userTitles.tmdbId, 2));
    expect(row.watchedAt).not.toBeNull();
    // Returning show: everything aired watched = caught up, still Watching.
    await mark("a", 2, 3, { includeEarlier: true });
    expect(await shelfOf("a")).toBe("watching");
  });

  it("two users never touch each other's watches or shelves", async () => {
    await mark("a", 1, 1);
    await mark("b", 1, 2);
    expect(await watchesOf("a")).toEqual(["1x1"]);
    expect(await watchesOf("b")).toEqual(["1x2"]);
    await mark("b", 1, 1, { watched: false }); // b never watched it: a's watch stays
    expect(await watchesOf("a")).toEqual(["1x1"]);
    await markSeason(db as never, "b", { showId: 1, season: 1, watched: false }, deps as never);
    expect(await watchesOf("a")).toEqual(["1x1"]);
    expect(await shelfOf("a")).toBe("watching");
  });
});

describe("markSeason", () => {
  it("marks every aired episode (not the unaired one) and unmarks the whole season", async () => {
    const r = await markSeason(db as never, "a", { showId: 1, season: 2, watched: true }, deps as never);
    expect(r).toMatchObject({ changed: 3, shelf: "watching" });
    expect(await watchesOf("a")).toEqual(["2x1", "2x2", "2x3"]);
    expect((await markSeason(db as never, "a", { showId: 1, season: 2, watched: true }, deps as never)).changed).toBe(0);
    const u = await markSeason(db as never, "a", { showId: 1, season: 2, watched: false }, deps as never);
    expect(u.changed).toBe(3);
    expect(await watchesOf("a")).toEqual([]);
  });

  it("marking the last season of an ended show moves it to Watched; unmarking it moves it back to Watching", async () => {
    const ms = (watched: boolean) => markSeason(db as never, "a", { showId: 2, season: 1, watched }, deps as never);
    expect((await ms(true)).shelf).toBe("watched");
    expect(await ms(false)).toMatchObject({ shelf: "watching", shelfChanged: true });
  });

  it("unknown / not-yet-aired seasons are clean errors", async () => {
    await expect(markSeason(db as never, "a", { showId: 1, season: 7, watched: true }, deps as never)).rejects.toThrow(/couldn’t find/);
    await seedSeasons(db, 1, { 1: [day(-100)], 2: [day(5), day(12)] }); // refreshed: season 2 is all in the future
    await expect(markSeason(db as never, "a", { showId: 1, season: 2, watched: true }, deps as never)).rejects.toThrow(/aired/);
  });
});

describe("rateSeason", () => {
  const rate = (user: string, season: number, rating: unknown) => rateSeason(db as never, user, { showId: 1, season, rating }, deps as never);
  it("rates, re-rates and clears; per user; doesn't move the shelf", async () => {
    expect(await rate("a", 1, 14)).toEqual({ rating: 14 });
    await rate("a", 1, 18);
    await rate("b", 1, 4);
    const rows = await db.select().from(userSeasonRatings);
    expect(rows.map((r) => [r.userId, r.rating]).sort()).toEqual([["a", 18], ["b", 4]]);
    expect(await shelfOf("a")).toBeNull();
    expect(await rate("a", 1, null)).toEqual({ rating: null });
    expect(await db.select().from(userSeasonRatings)).toHaveLength(1);
  });
  it("validates: 1..20 integer, real seasons only, aired only", async () => {
    for (const bad of [0, 21, 1.5, "5", -1]) await expect(rate("a", 1, bad)).rejects.toThrow();
    await expect(rate("a", 0, 5)).rejects.toThrow(); // specials
    await expect(rate("a", 8, 5)).rejects.toThrow(/hasn’t aired/);
    expect(await db.select().from(userSeasonRatings)).toHaveLength(0);
  });
});

describe("getShowProgress", () => {
  const prog = (user = "a", showId = 1) => getShowProgress(db as never, user, showId);

  it("before anything is watched", async () => {
    const p = await prog();
    expect(p).toMatchObject({ showId: 1, shelf: null, hasEpisodes: true, aired: 7, watched: 0, pct: 0, started: false, caughtUp: false, complete: false, behind: 7, suggestedShelf: null, ended: false });
    expect(p.upNext).toMatchObject({ season: 1, episode: 1, name: "Ep 1x1", aired: true, watched: false });
    expect(p.seasons.map((s) => [s.season, s.total, s.aired, s.watched, s.upcoming])).toEqual([[1, 4, 4, 0, false], [2, 4, 3, 0, false]]);
    expect(p.specials).toMatchObject({ season: 0, total: 1 });
    expect(p.upcomingDrops.map((d) => [d.season, d.date, d.kind])).toEqual([[2, day(7), "episode"]]);
    expect(p.notify).toEqual({ mode: null, effective: [] });
  });

  it("counts, up next, caught up, rating and shelf-aware notification settings", async () => {
    await mark("a", 1, 4, { includeEarlier: true });
    await rateSeason(db as never, "a", { showId: 1, season: 1, rating: 16 }, deps as never);
    let p = await prog();
    expect(p).toMatchObject({ shelf: "watching", watched: 4, pct: 57, started: true, caughtUp: false, behind: 3 });
    expect(p.upNext).toMatchObject({ season: 2, episode: 1 });
    expect(p.seasons[0]).toMatchObject({ complete: true, pct: 100, rating: 16 });
    expect(p.notify.effective).toEqual(["tv_new_episodes", "tv_season_announced", "tv_season_premiere"]);
    await mark("a", 2, 3);
    p = await prog();
    expect(p).toMatchObject({ caughtUp: true, complete: false, upNext: null, behind: 0 });
    // Per-title mode and a global switch change what it will alert about.
    await setTitleNotifyMode(db as never, "a", 1, "seasons");
    expect((await prog()).notify).toEqual({ mode: "seasons", effective: ["tv_season_announced", "tv_season_premiere"] });
    await setNotificationPref(db as never, "a", "tv_season_announced", false);
    expect((await prog()).notify.effective).toEqual(["tv_season_premiere"]);
  });

  it("a Watched show shows new episodes since it was finished; suggestions", async () => {
    await mark("a", 1, 4, { includeEarlier: true });
    await setShelf("a", 1, "watched", new Date(Date.now() - 30 * 86_400_000)); // finished 30 days ago
    const p = await prog();
    expect(p.shelf).toBe("watched");
    expect(p.newEpisodes).toBe(3); // S2 E1-3 aired -20, -13, -6 days ago: after the finish day
    expect(p.suggestedShelf).toBeNull();
    await setShelf("a", 1, "want_to_watch");
    expect((await prog()).suggestedShelf).toBe("watching");
    // An ended show, fully watched but still on Watching: suggest Watched.
    await markEpisode(db as never, "a", { showId: 2, season: 1, episode: 3, watched: true, includeEarlier: true }, deps as never);
    await setShelf("a", 2, "watching");
    expect((await prog("a", 2)).suggestedShelf).toBe("watched");
  });

  it("no episodes cached yet: hasEpisodes false, nothing breaks", async () => {
    await mkShow(db, 9);
    expect(await prog("a", 9)).toMatchObject({ hasEpisodes: false, seasons: [], aired: 0, upNext: null, specials: null });
  });

  it("getSeasonEpisodes carries the watched flags of that user only", async () => {
    await mark("a", 2, 1);
    await mark("b", 2, 2);
    const a = await getSeasonEpisodes(db as never, "a", 1, 2);
    expect(a.map((e) => [e.episode, e.watched, e.aired])).toEqual([[1, true, true], [2, false, true], [3, false, true], [4, false, false]]);
    expect(a[0].watchedAt).toBeInstanceOf(Date);
  });
});

describe("getUpNext (Continue watching)", () => {
  it("lists Watching shows with an aired episode waiting, newest activity first; skips caught up, other shelves and other users", async () => {
    await mkShow(db, 3);
    await seedSeasons(db, 3, { 1: [day(-10), day(-3)] });
    await mkShow(db, 4);
    await seedSeasons(db, 4, { 1: [day(-10)] });
    await mark("a", 1, 2); // show 1 → Watching, up next S1 E3
    await new Promise((r) => setTimeout(r, 15));
    await markEpisode(db as never, "a", { showId: 3, season: 1, episode: 1, watched: true }, deps as never); // newer activity
    await markEpisode(db as never, "a", { showId: 4, season: 1, episode: 1, watched: true }, deps as never); // caught up
    await mark("b", 1, 1);
    await mkShow(db, 5);
    await seedSeasons(db, 5, { 1: [day(-2)] });
    await setShelf("a", 5, "want_to_watch"); // not Watching
    await mkShow(db, 6); // Watching but its episodes aren't cached
    await setShelf("a", 6, "watching");
    const items = await getUpNext(db as never, "a");
    expect(items.map((i) => [i.showId, i.episode.season, i.episode.episode, i.behind])).toEqual([[3, 1, 2, 1], [1, 1, 3, 5]]);
    expect(items[0]).toMatchObject({ name: "Show 3", started: true });
    expect(await getUpNext(db as never, "a", 1)).toHaveLength(1);
    expect((await getUpNext(db as never, "b")).map((i) => i.showId)).toEqual([1]);
  });
});

describe("getTvSchedule", () => {
  it("release days of the user's shows in a range, labelled against the whole season; Stopped shows and other users' shows are left out", async () => {
    // Wednesday-style split season: 4 on day+3, 4 on day+10; weekly show; a Stopped show.
    await mkShow(db, 7, { name: "Wednesday" });
    await seedSeasons(db, 7, { 2: [...Array(4).fill(day(3)), ...Array(4).fill(day(10))] });
    await mkShow(db, 8);
    await seedSeasons(db, 8, { 1: [day(5)] });
    await mkShow(db, 9);
    await seedSeasons(db, 9, { 1: [day(5)] });
    await setShelf("a", 7, "watching");
    await setShelf("a", 1, "watching"); // S2 E4 comes out day+7
    await setShelf("a", 8, "want_to_watch");
    await setShelf("a", 9, "stopped");
    await setShelf("b", 8, "watching");
    const all = await getTvSchedule(db as never, "a", day(0), day(14));
    expect(all.map((d) => [d.date, d.showId, d.kind, d.part])).toEqual([
      [day(3), 7, "part", 1],
      [day(5), 8, "episode", null],
      [day(7), 1, "episode", null],
      [day(10), 7, "part", 2],
    ]);
    // Only the second part is in range: still "Part 2".
    const later = await getTvSchedule(db as never, "a", day(8), day(14));
    expect(later).toHaveLength(1);
    expect(later[0]).toMatchObject({ showName: "Wednesday", part: 2, parts: 2, count: 4, watched: false, shelf: "watching" });
    expect(await getTvSchedule(db as never, "b", day(0), day(14))).toHaveLength(1);
  });
});
