import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import { setNotificationPref, setTitleNotifyMode } from "../lib/notification-prefs";
import { tvNotificationText } from "../lib/tv-tracking";
import { fakeTmdb, makeDb, mkShow, mkUser, seedSeasons, tmdbSeasons } from "../test/tv-helpers";
import type { SyncDb } from "./run";
import { autoCompleteShows, dueWatchlistShows, notifyDrops, notifyOnYourServices, notifySeasonsAnnounced, refreshWatchlistShows, runTvTrackingSync } from "./tv-notify";
import { notifyNowStreaming, dueWatchlistMovies } from "./watchlist";
import { pruneSeasonCache, readShowSeasons, refreshShowSeasons, trackedShowIds } from "./tv-seasons";

const { notifications, userTitles, userEpisodeWatches, showEpisodes, showSeasons, shows, titleNotify, notificationPrefs, providers, services, showAvailability, movies, syncState } = schema;
const today = todayUS();
const day = (n: number) => addDays(today, n);
const DAY = 86_400_000;
const LONG_AGO = new Date(Date.now() - 90 * DAY);

let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("tv-notify");
});
beforeEach(async () => {
  for (const t of [notifications, userEpisodeWatches, titleNotify, notificationPrefs, userTitles, showAvailability, showEpisodes, showSeasons, shows, movies, syncState, schema.user]) await db.delete(t);
  for (const u of ["a", "b", "c", "d", "e", "f"]) await mkUser(db, u);
  await mkShow(db, 10, { name: "Severance" });
});

const follow = (user: string, showId: number, status: "want_to_watch" | "watching" | "watched" | "stopped", addedAt = LONG_AGO, over: Partial<typeof userTitles.$inferInsert> = {}) =>
  db.insert(userTitles).values({ userId: user, mediaType: "tv", tmdbId: showId, status, addedAt, statusChangedAt: addedAt, ...over });
const notes = async (type?: string) => (await db.select().from(notifications)).filter((n) => !type || n.type === type).sort((x, y) => x.userId.localeCompare(y.userId) || (x.dedupeKey ?? "").localeCompare(y.dedupeKey ?? ""));
const summary = async (type?: string) => (await notes(type)).map((n) => `${n.userId}:${n.type}:${n.dedupeKey}`);

describe("drops: one alert per release day", () => {
  it("weekly: one alert for today's episode to Watching users; defaults and settings decide who", async () => {
    await seedSeasons(db, 10, { 2: [day(-28), day(-21), day(-14), day(-7), day(0), day(7)] }); // E5 comes out today
    await follow("a", 10, "watching");
    await follow("b", 10, "watched"); // Watched: new seasons only
    await follow("c", 10, "stopped");
    await follow("d", 10, "want_to_watch");
    await follow("e", 10, "watching");
    await setTitleNotifyMode(db, "e", 10, "seasons"); // per-title: new seasons only
    await follow("f", 10, "watching");
    await setNotificationPref(db, "f", "tv_new_episodes", false); // global off
    expect(await notifyDrops(db)).toBe(1);
    const [n] = await notes();
    expect(n).toMatchObject({ userId: "a", type: "tv_new_episodes", mediaType: "tv", tmdbId: 10, dedupeKey: `S2-${day(0)}` });
    expect(n.payload).toMatchObject({ season: 2, kind: "episode", first: 5, last: 5, count: 1, date: day(0) });
    expect(n.payload).not.toHaveProperty("showName"); // no TMDB data in the row: the bell looks the name up
    expect(n.payload).not.toHaveProperty("posterPath");
    expect(tvNotificationText({ type: "tv_new_episodes", payload: { ...(n.payload as object), showName: "Severance" } as never })).toBe("Severance: new episode, S2 E5");
  });

  it("reruns and the next day's run never duplicate; the next release day is a new alert", async () => {
    await seedSeasons(db, 10, { 2: [day(-7), day(0), day(7)] });
    await follow("a", 10, "watching");
    await notifyDrops(db);
    await notifyDrops(db);
    await notifyDrops(db, new Date(Date.now() + DAY)); // tomorrow's run still sees today inside the lookback
    expect(await summary()).toEqual([`a:tv_new_episodes:S2-${day(0)}`]);
    // A week later the next episode is today's drop; the earlier one is outside the window.
    await notifyDrops(db, new Date(Date.now() + 7 * DAY));
    expect(await summary()).toEqual([`a:tv_new_episodes:S2-${day(0)}`, `a:tv_new_episodes:S2-${day(7)}`]);
  });

  it("all at once: ONE alert for the whole season", async () => {
    await mkShow(db, 11, { name: "The Bear" });
    await seedSeasons(db, 11, { 3: Array(10).fill(day(0)) });
    await follow("a", 11, "watching");
    expect(await notifyDrops(db)).toBe(1);
    const [n] = await notes();
    expect(n.payload).toMatchObject({ kind: "season", count: 10, total: 10 });
    expect(tvNotificationText({ type: "tv_new_episodes", payload: { ...(n.payload as object), showName: "The Bear" } as never })).toBe("The Bear: Season 3 is out, all 10 episodes");
  });

  it("split season: one alert per part (Part 2 today; Part 1 is older than the lookback)", async () => {
    await mkShow(db, 12, { name: "Wednesday" });
    await seedSeasons(db, 12, { 2: [...Array(4).fill(day(-28)), ...Array(4).fill(day(0))] });
    await follow("a", 12, "watching");
    await notifyDrops(db);
    const [n] = await notes();
    expect(n.dedupeKey).toBe(`S2-${day(0)}`);
    expect(tvNotificationText({ type: "tv_new_episodes", payload: { ...(n.payload as object), showName: "Wednesday" } as never })).toBe("Wednesday: Season 2 Part 2 is out, 4 episodes");
  });

  it("premiere batch: Watching users get the drop alert, Watched users get the premiere alert (never both)", async () => {
    await mkShow(db, 13, { name: "New Show" });
    await seedSeasons(db, 13, { 1: [day(0), day(0), day(0), day(7), day(14)] });
    await follow("a", 13, "watching");
    await follow("b", 13, "watched");
    await follow("c", 13, "stopped");
    await notifyDrops(db);
    expect(await summary()).toEqual([`a:tv_new_episodes:S1-${day(0)}`, "b:tv_season_premiere:S1"]);
    const b = (await notes("tv_season_premiere"))[0];
    expect(tvNotificationText({ type: "tv_season_premiere", payload: { ...(b.payload as object), showName: "New Show" } as never })).toBe("New Show: Season 1 is out, first 3 episodes");
    // A mid-season drop is not a premiere: Watched users get nothing.
    await db.delete(notifications);
    await db.delete(showEpisodes);
    await seedSeasons(db, 13, { 1: [day(-14), day(-7), day(0), day(7)] });
    await notifyDrops(db);
    expect(await summary()).toEqual([`a:tv_new_episodes:S1-${day(0)}`]);
  });

  it("a Watching user with drops switched off globally still gets the premiere", async () => {
    await seedSeasons(db, 10, { 3: [day(0), day(7)] });
    await follow("a", 10, "watching");
    await setNotificationPref(db, "a", "tv_new_episodes", false);
    await notifyDrops(db);
    expect(await summary()).toEqual(["a:tv_season_premiere:S3"]);
    await setNotificationPref(db, "a", "tv_season_premiere", false);
    await db.delete(notifications);
    await notifyDrops(db);
    expect(await summary()).toEqual([]);
  });

  it("no backfill spam: nothing for days before the user added the show, or episodes they already watched; the drop day itself counts", async () => {
    await seedSeasons(db, 10, { 2: [day(-2), day(-1), day(0)] });
    await follow("a", 10, "watching", new Date()); // added just now
    await follow("b", 10, "watching", new Date(`${day(-1)}T17:00:00Z`)); // added around noon yesterday (US): yesterday's and today's drops, not the day before
    await follow("c", 10, "watching", LONG_AGO);
    await db.insert(userEpisodeWatches).values({ userId: "c", showId: 10, seasonNumber: 2, episodeNumber: 3 }); // already watched today's episode
    await notifyDrops(db);
    expect(await summary()).toEqual([`a:tv_new_episodes:S2-${day(0)}`, `b:tv_new_episodes:S2-${day(-1)}`, `b:tv_new_episodes:S2-${day(0)}`, `c:tv_new_episodes:S2-${day(-2)}`, `c:tv_new_episodes:S2-${day(-1)}`]);
  });

  it("a per-title 'all' gives a Watched or Stopped show every drop; 'off' silences a Watching one", async () => {
    await seedSeasons(db, 10, { 2: [day(-7), day(0)] });
    await follow("a", 10, "watching");
    await follow("b", 10, "watched");
    await follow("c", 10, "stopped");
    await follow("d", 10, "watching");
    await setTitleNotifyMode(db, "b", 10, "all");
    await setTitleNotifyMode(db, "c", 10, "all");
    await setTitleNotifyMode(db, "d", 10, "off");
    await notifyDrops(db);
    expect((await notes()).map((n) => n.userId)).toEqual(["a", "b", "c"]);
    // A global off still beats 'all'.
    await db.delete(notifications);
    await setNotificationPref(db, "b", "tv_new_episodes", false);
    await notifyDrops(db);
    expect((await notes()).map((n) => n.userId)).toEqual(["a", "c"]);
  });
});

describe("season announcements", () => {
  it("baseline: the first store never announces; a season that shows up (or gets a date) later does, once, to the right people", async () => {
    const data = { 10: tmdbSeasons({ 1: [day(-300)], 2: [day(-100)], 3: [] }, { dates: { 3: null } }) };
    const tm = fakeTmdb(data);
    await follow("a", 10, "watching", new Date(Date.now() - DAY));
    await follow("b", 10, "watched", new Date(Date.now() - DAY));
    await follow("c", 10, "stopped", new Date(Date.now() - DAY));
    await follow("d", 10, "want_to_watch", new Date(Date.now() - DAY));
    await follow("e", 10, "watching", new Date(Date.now() - DAY));
    await setTitleNotifyMode(db, "e", 10, "off");
    await refreshShowSeasons(db, 10, { fetch: tm }); // first store = baseline
    expect(await notifySeasonsAnnounced(db)).toBe(0);
    // Season 3 gets a date, season 4 appears dated, both ahead; a late follower joins after.
    data[10] = tmdbSeasons({ 1: [day(-300)], 2: [day(-100)], 3: [day(40), day(47)], 4: [day(400)] });
    await refreshShowSeasons(db, 10, { fetch: tm, force: true });
    await mkUser(db, "g");
    await follow("g", 10, "watching", new Date(Date.now() + 3_600_000)); // followed after we saw the dates
    expect(await notifySeasonsAnnounced(db)).toBe(6); // a, b, d × seasons 3 and 4
    expect(await summary("tv_season_announced")).toEqual(["a:tv_season_announced:S3", "a:tv_season_announced:S4", "b:tv_season_announced:S3", "b:tv_season_announced:S4", "d:tv_season_announced:S3", "d:tv_season_announced:S4"]);
    const s3 = (await notes("tv_season_announced"))[0];
    expect(s3.payload).toMatchObject({ season: 3, date: day(40), episodes: 2 });
    expect(s3.payload).not.toHaveProperty("showName");
    expect(s3.payload).not.toHaveProperty("posterPath");
    expect(tvNotificationText({ type: "tv_season_announced", payload: { ...(s3.payload as object), showName: "Severance" } as never }, today)).toMatch(/^Severance: Season 3 announced, coming [A-Z][a-z]{2} \d+/);
    expect(await notifySeasonsAnnounced(db)).toBe(0); // rerun-safe
  });

  it("a season whose premiere already passed is the premiere alert's business, not an announcement; the global toggle and 'seasons' mode apply", async () => {
    const data = { 10: tmdbSeasons({ 1: [day(-300)] }) };
    const tm = fakeTmdb(data);
    await follow("a", 10, "watched", new Date(Date.now() - DAY));
    await follow("b", 10, "watched", new Date(Date.now() - DAY));
    await setNotificationPref(db, "b", "tv_season_announced", false);
    await refreshShowSeasons(db, 10, { fetch: tm });
    data[10] = tmdbSeasons({ 1: [day(-300)], 2: [day(-1)], 3: [day(30)] });
    await refreshShowSeasons(db, 10, { fetch: tm, force: true });
    await notifySeasonsAnnounced(db);
    expect(await summary()).toEqual(["a:tv_season_announced:S3"]);
  });
});

describe("tv_on_your_services", () => {
  beforeEach(async () => {
    await db.insert(services).values({ key: "netflix", name: "Netflix", sortOrder: 1 }).onConflictDoNothing();
    await db.insert(services).values({ key: "hulu", name: "Hulu", sortOrder: 2 }).onConflictDoNothing();
    await db.insert(providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 15, name: "Hulu", serviceKey: "hulu" }]).onConflictDoNothing();
  });
  const avail = (showId: number, providerId: number, type: "flatrate" | "rent" | "free" | "ads" | "buy") => db.insert(showAvailability).values({ showId, providerId, type }).onConflictDoNothing();

  it("tells a Want-to-watch user when a show that wasn't available reaches one of THEIR services, once", async () => {
    await mkUser(db, "a", ["netflix"]);
    await mkUser(db, "b", ["hulu"]); // a different service
    await mkUser(db, "c"); // no services saved
    await mkUser(db, "d", ["netflix"]); // was available when saved
    await mkUser(db, "e", ["netflix"]); // Watching, not waiting
    for (const u of ["a", "b", "c"]) await follow(u, 10, "want_to_watch", LONG_AGO, { availableAtAdd: false });
    await follow("d", 10, "want_to_watch", LONG_AGO, { availableAtAdd: true });
    await follow("e", 10, "watching");
    expect(await notifyOnYourServices(db)).toBe(0); // not available yet
    await db.update(shows).set({ isAvailable: true }).where(eq(shows.tmdbId, 10));
    await avail(10, 8, "flatrate");
    await avail(10, 15, "rent"); // rent doesn't count for Hulu
    expect(await notifyOnYourServices(db)).toBe(1);
    const [n] = await notes();
    expect(n).toMatchObject({ userId: "a", type: "tv_on_your_services", dedupeKey: "services", tmdbId: 10 });
    expect(n.payload).toEqual({ services: ["Netflix"] });
    const [row] = await db.select().from(userTitles).where(and(eq(userTitles.userId, "a")));
    expect(row.notifiedAt).not.toBeNull();
    expect(await notifyOnYourServices(db)).toBe(0);
    // Hulu subscribers hear when it gets a Hulu subscription; users who saved no services are still waiting.
    await avail(10, 15, "flatrate");
    expect(await notifyOnYourServices(db)).toBe(1);
    expect((await notes()).map((x) => x.userId)).toEqual(["a", "b"]);
    const [c] = await db.select().from(userTitles).where(eq(userTitles.userId, "c"));
    expect(c.notifiedAt).toBeNull();
  });

  it("respects the global toggle and per-title mode, but still marks it announced (switching on later doesn't flood)", async () => {
    await mkUser(db, "a", ["netflix"]);
    await mkUser(db, "b", ["netflix"]);
    await follow("a", 10, "want_to_watch", LONG_AGO, { availableAtAdd: false });
    await follow("b", 10, "want_to_watch", LONG_AGO, { availableAtAdd: false });
    await setNotificationPref(db, "a", "tv_on_your_services", false);
    await setTitleNotifyMode(db, "b", 10, "seasons");
    await db.update(shows).set({ isAvailable: true }).where(eq(shows.tmdbId, 10));
    await avail(10, 8, "flatrate");
    expect(await notifyOnYourServices(db)).toBe(0);
    expect((await db.select().from(userTitles)).every((r) => r.notifiedAt !== null)).toBe(true);
  });

  it("the movie watchlist step ignores TV rows (same TMDB id, different thing)", async () => {
    await db.insert(movies).values({ tmdbId: 10, title: "A Movie", sortTitle: "movie", isAvailable: true });
    await follow("a", 10, "want_to_watch", LONG_AGO, { availableAtAdd: false });
    expect(await notifyNowStreaming(db)).toBe(0);
    expect(await dueWatchlistMovies(db)).toEqual([]);
    expect(await notes()).toEqual([]);
    const [row] = await db.select().from(userTitles);
    expect(row.notifiedAt).toBeNull();
  });

  it("refreshWatchlistShows re-fetches waiting shows that aren't available, about once a day", async () => {
    await mkShow(db, 20, { isAvailable: false, detailsFetchedAt: new Date(Date.now() - 2 * DAY) });
    await mkShow(db, 21, { isAvailable: false, detailsFetchedAt: new Date() }); // checked a minute ago
    await mkShow(db, 22, { isAvailable: true });
    for (const id of [20, 21, 22]) await follow("a", id, "want_to_watch", LONG_AGO, { availableAtAdd: false });
    await follow("a", 10, "watching");
    expect(await dueWatchlistShows(db)).toEqual([20]);
    const sync = vi.fn(async () => {});
    expect(await refreshWatchlistShows(db, sync, Date.now() + 60_000)).toEqual({ checked: 1, failed: 0 });
    expect(sync).toHaveBeenCalledWith(db, 20);
    const failing = vi.fn(async () => {
      throw new Error("x");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await refreshWatchlistShows(db, failing, Date.now() + 60_000)).toEqual({ checked: 0, failed: 1 });
  });
});

describe("autoCompleteShows", () => {
  it("an ended show on Watching with everything watched becomes Watched; others stay", async () => {
    await mkShow(db, 30, { status: "Ended" });
    await mkShow(db, 31, { status: "Ended" });
    await mkShow(db, 32, { status: "Returning Series" });
    for (const id of [30, 31, 32]) await seedSeasons(db, id, { 1: [day(-20), day(-10)] });
    for (const id of [30, 31, 32]) await follow("a", id, "watching");
    await follow("b", 30, "watching"); // watched nothing: stays
    for (const [id, eps] of [[30, [1, 2]], [31, [1]], [32, [1, 2]]] as const) for (const e of eps) await db.insert(userEpisodeWatches).values({ userId: "a", showId: id, seasonNumber: 1, episodeNumber: e });
    expect(await autoCompleteShows(db)).toBe(1);
    const status = async (u: string, id: number) => (await db.select().from(userTitles).where(and(eq(userTitles.userId, u), eq(userTitles.tmdbId, id))))[0].status;
    expect([await status("a", 30), await status("a", 31), await status("a", 32), await status("b", 30)]).toEqual(["watched", "watching", "watching", "watching"]);
  });
});

describe("runTvTrackingSync", () => {
  it("fills tracked shows' seasons then notifies, in one run; an untracked show is not fetched", async () => {
    await mkShow(db, 40);
    const data = { 10: tmdbSeasons({ 1: [day(-14), day(-7), day(0)] }), 40: tmdbSeasons({ 1: [day(0)] }) };
    const tm = fakeTmdb(data);
    await follow("a", 10, "watching");
    const s = await runTvTrackingSync(db, { deadline: Date.now() + 60_000, syncShow: async () => {}, fetch: tm });
    expect(tm.calls.map((c) => c.id)).toEqual([10]);
    expect(s).toMatchObject({ seasonsRefreshed: 1, seasonsFailed: 0, seasonsRemaining: 0, drops: 1 });
    expect(await summary()).toEqual([`a:tv_new_episodes:S1-${day(0)}`]);
    // Second run: nothing due, nothing new.
    tm.calls.length = 0;
    expect(await runTvTrackingSync(db, { deadline: Date.now() + 60_000, syncShow: async () => {}, fetch: tm })).toMatchObject({ seasonsRefreshed: 0, drops: 0 });
    expect(tm.calls).toHaveLength(0);
    expect((await readShowSeasons(db, 10)).episodes).toHaveLength(3);
  });

  it("a TMDB failure for one show doesn't stop the others or the notifications", async () => {
    await mkShow(db, 41);
    await follow("a", 10, "watching");
    await follow("a", 41, "watching");
    const good = fakeTmdb({ 10: tmdbSeasons({ 1: [day(0)] }) });
    const fetch = async (id: number, nums: number[]) => {
      if (id === 41) throw new Error("TMDB 500");
      return good(id, nums);
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await runTvTrackingSync(db, { deadline: Date.now() + 60_000, syncShow: async () => {}, fetch });
    expect(s).toMatchObject({ seasonsRefreshed: 1, seasonsFailed: 1, drops: 1 });
  });

  it("stops at its deadline and resumes: the remaining shows are still due next run", async () => {
    for (let id = 50; id < 56; id++) {
      await mkShow(db, id);
      await follow("a", id, "watching");
    }
    const data = Object.fromEntries([50, 51, 52, 53, 54, 55].map((id) => [id, tmdbSeasons({ 1: [day(-5)] })]));
    const tm = fakeTmdb(data);
    const first = await runTvTrackingSync(db, { deadline: Date.now() - 1, syncShow: async () => {}, fetch: tm });
    expect(first.seasonsRefreshed).toBe(0);
    expect(first.seasonsRemaining).toBe(6);
    const second = await runTvTrackingSync(db, { deadline: Date.now() + 60_000, syncShow: async () => {}, fetch: tm });
    expect(second.seasonsRefreshed).toBe(6);
  });
});

describe("the bell works without a shelf", () => {
  const choose = (user: string, showId: number, mode: "all" | "seasons" | "off", at = LONG_AGO) => db.insert(titleNotify).values({ userId: user, mediaType: "tv", tmdbId: showId, mode, updatedAt: at });

  it("Every release on a show that is on NO shelf sends the drop; New seasons only sends just the premiere; Off and no choice send nothing", async () => {
    await seedSeasons(db, 10, { 2: [day(-14), day(-7), day(0)] }); // today: E3 (weekly)
    await mkShow(db, 11, { name: "The Bear" });
    await seedSeasons(db, 11, { 1: [day(0), day(0), day(0)] }); // today: the whole season, a premiere
    await choose("a", 10, "all");
    await choose("b", 10, "seasons");
    await choose("c", 10, "off");
    await choose("e", 11, "seasons");
    // d has no choice at all and no shelf; f is on a shelf and chose nothing (the shelf default applies, as before).
    await follow("f", 10, "watching");
    expect(await notifyDrops(db)).toBe(3);
    expect(await summary()).toEqual([`a:tv_new_episodes:S2-${day(0)}`, `e:tv_season_premiere:S1`, `f:tv_new_episodes:S2-${day(0)}`]);
  });

  it("nothing for days before they made the choice; the global toggle still beats it; a shelf row wins over double counting", async () => {
    await seedSeasons(db, 10, { 2: [day(-2), day(-1), day(0)] });
    await choose("a", 10, "all", new Date()); // chose just now: today's drop counts, earlier days don't
    await choose("b", 10, "all");
    await setNotificationPref(db, "b", "tv_new_episodes", false);
    await choose("c", 10, "all");
    await follow("c", 10, "stopped", LONG_AGO); // on a shelf too: still exactly one recipient row
    await notifyDrops(db);
    // b turned drops off globally: the premiere alert is all it gets (as for any user without drops).
    expect(await summary()).toEqual([`a:tv_new_episodes:S2-${day(0)}`, `b:tv_season_premiere:S2`, `c:tv_new_episodes:S2-${day(-2)}`, `c:tv_new_episodes:S2-${day(-1)}`, `c:tv_new_episodes:S2-${day(0)}`]);
  });

  it("a new season announced later reaches a shelf-less 'New seasons only' user (once), not 'Off'", async () => {
    const t0 = new Date(Date.now() - 3 * DAY);
    await seedSeasons(db, 10, { 1: [day(-100)] }, new Date(Date.now() - 30 * DAY)); // baseline
    await choose("a", 10, "seasons", new Date(Date.now() - 10 * DAY));
    await choose("b", 10, "off", new Date(Date.now() - 10 * DAY));
    const t = tmdbSeasons({ 1: [day(-100)], 2: [day(60)] });
    await db.update(showSeasons).set({ checkedAt: new Date(0) }).where(eq(showSeasons.showId, 10));
    await refreshShowSeasons(db, 10, { fetch: fakeTmdb({ 10: t }), force: true, now: t0 });
    await notifySeasonsAnnounced(db);
    await notifySeasonsAnnounced(db);
    expect(await summary()).toEqual(["a:tv_season_announced:S2"]);
  });

  it("the show counts as tracked: its seasons are filled by the sync, and it isn't pruned", async () => {
    await choose("a", 10, "all");
    await mkShow(db, 12);
    await choose("b", 12, "off"); // Off tracks nothing
    const tm = fakeTmdb({ 10: tmdbSeasons({ 1: [day(-14), day(0)] }), 12: tmdbSeasons({ 1: [day(0)] }) });
    const s = await runTvTrackingSync(db, { deadline: Date.now() + 60_000, syncShow: async () => {}, fetch: tm });
    expect(tm.calls.map((c) => c.id)).toEqual([10]);
    expect(s).toMatchObject({ seasonsRefreshed: 1, drops: 1 });
    expect(await summary()).toEqual([`a:tv_new_episodes:S1-${day(0)}`]);
    expect(await trackedShowIds(db)).toEqual([10]);
    expect(await pruneSeasonCache(db, new Date(Date.now() + 100 * DAY))).toBe(0);
  });
});
