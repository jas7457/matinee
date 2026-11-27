import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { readShowSeasons } from "../sync/tv-seasons";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { addDays, todayUS } from "./format";
import { blockUser, muteFriend, unmuteFriend } from "./friends";
import { setFeedFriendReviews } from "./notification-prefs";
import { getActivity } from "./social-queries";
import { rateSeason } from "./tv-watch";
import { rateEpisode, reviewEpisode, reviewSeason } from "./tv-reviews";

const { friendships, userBlocks, userMutes, userSettings, userTitles, userEpisodeRatings, userEpisodeWatches, userSeasonRatings, userSeasonReviews, showEpisodes, showSeasons, shows, movies } = schema;
const day = (n: number) => addDays(todayUS(), n);

let db: SyncDb;
const deps = { getSeasons: (d: never, id: number) => readShowSeasons(d, id) } as never;
const ep = (u: string, e: number, text: string, visibility = "friends", showId = 1) => reviewEpisode(db as never, u, { showId, season: 1, episode: e, text, visibility }, deps);
const epRate = (u: string, e: number, rating: number) => rateEpisode(db as never, u, { showId: 1, season: 1, episode: e, rating }, deps);
const season = (u: string, text: string, visibility = "friends", n = 1) => reviewSeason(db as never, u, { showId: 1, season: n, text, visibility }, deps);
// Reviewing an episode also puts the show on Watching, which is a (title) entry of its own: `feed` looks at season / episode entries, `all` at everything.
const all = async (me = "a", page = 1) => (await getActivity(db as never, me, page)).items;
const feed = async (me = "a", page = 1) => (await all(me, page)).filter((i) => i.scope !== "title");
const line = (i: Awaited<ReturnType<typeof feed>>[number]) => `${i.who.handle}|${i.scope}|${i.kind}|${i.label ?? ""}|${i.review ?? ""}|${i.rating ?? ""}`;

beforeAll(async () => {
  db = await makeDb("activity-reviews");
});
beforeEach(async () => {
  for (const t of [userMutes, userBlocks, friendships, userEpisodeRatings, userEpisodeWatches, userSeasonRatings, userSeasonReviews, userTitles, showEpisodes, showSeasons, shows, movies, userSettings, schema.user]) await db.delete(t);
  // a = viewer; b, c = friends; d = stranger
  for (const u of ["a", "b", "c", "d"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `h_${u}` }).onConflictDoNothing();
  }
  for (const f of ["b", "c"]) await db.insert(friendships).values({ requesterId: "a", addresseeId: f, status: "accepted" });
  await mkShow(db, 1, { name: "The Bear" });
  await seedSeasons(db, 1, { 1: [day(-30), day(-23), day(-16)], 2: [day(-9), day(-2)] });
  await mkShow(db, 2, { name: "Other" });
  await seedSeasons(db, 2, { 1: [day(-5)] });
});

describe("activity feed: season and episode reviews / ratings", () => {
  it("lists a friend's episode and season reviews with the show, the label and a link to the season", async () => {
    await ep("b", 2, "Great hour", "friends");
    await season("b", "A fine season", "public");
    const items = await feed();
    expect(items.map(line).sort()).toEqual(["h_b|episode|review|S1 E2|Great hour|", "h_b|season|review|Season 1|A fine season|"]);
    const e = items.find((i) => i.scope === "episode")!;
    expect(e).toMatchObject({ mediaType: "tv", tmdbId: 1, title: "The Bear", href: "/tv/1?season=1#seasons" });
  });

  it("one entry per (friend, show, kind): the latest episode wins; a movie review and a show review stay separate entries", async () => {
    await ep("b", 1, "First");
    await ep("b", 2, "Second");
    await ep("b", 1, "Third, edited", "friends"); // latest event
    await db.update(userEpisodeRatings).set({ reviewUpdatedAt: new Date(Date.now() - 5_000) }).where(eq(userEpisodeRatings.episodeNumber, 2));
    await season("b", "S1 review");
    await season("b", "S2 review", "friends", 2);
    const items = await feed();
    expect(items.filter((i) => i.scope === "episode")).toHaveLength(1);
    expect(items.filter((i) => i.scope === "season")).toHaveLength(1);
    // another show is another entry
    await ep("b", 1, "Other show", "friends", 2);
    expect((await feed()).filter((i) => i.scope === "episode")).toHaveLength(2);
    // titles keep working: a movie review and a show review of the same id
    await db.insert(movies).values({ tmdbId: 1, title: "Movie 1", sortTitle: "movie 1", isAvailable: true });
    await db.delete(userTitles); // (reviewing episodes put the shows on Watching)
    await db.insert(userTitles).values([
      { userId: "b", mediaType: "movie", tmdbId: 1, status: "watched", review: "Movie review", reviewVisibility: "friends", reviewUpdatedAt: new Date() },
      { userId: "b", mediaType: "tv", tmdbId: 1, status: "watching", review: "Show review", reviewVisibility: "friends", reviewUpdatedAt: new Date() },
    ]);
    expect((await all()).filter((i) => i.scope === "title").map((i) => i.mediaType).sort()).toEqual(["movie", "tv"]);
  });

  it("ratings count too: an episode or season rating without text is an entry; stars need their shelves visible to friends", async () => {
    await epRate("b", 2, 18);
    await rateSeason(db as never, "c", { showId: 1, season: 1, rating: 14 }, deps);
    expect((await feed()).map(line).sort()).toEqual(["h_b|episode|rating|S1 E2||18", "h_c|season|rating|Season 1||14"]);
    await db.update(userSettings).set({ shelvesVisibility: "private" }).where(eq(userSettings.userId, "b"));
    expect((await feed()).map(line)).toEqual(["h_c|season|rating|Season 1||14"]);
    // …but a review of theirs still shows (its own visibility), without the stars
    await ep("b", 2, "Still shown");
    expect((await feed()).map(line).sort()).toEqual(["h_b|episode|review|S1 E2|Still shown|", "h_c|season|rating|Season 1||14"]);
  });

  it("visibility: private reviews never, friends-only to friends, strangers' never (not friends of the viewer)", async () => {
    await ep("b", 1, "Private one", "private");
    await season("c", "Friends one", "friends");
    await ep("d", 1, "Stranger public", "public");
    expect((await feed()).map(line)).toEqual(["h_c|season|review|Season 1|Friends one|"]);
    await season("c", "Now private", "private");
    expect(await feed()).toEqual([]);
    // a friend sees their other friends' reviews only if they are friends of THEIRS: d sees nothing of b's
    expect(await feed("d")).toEqual([]);
  });

  it("mute: a muted friend's whole activity (titles, seasons, episodes) is gone from my feed, the others stay; unmute brings it back", async () => {
    await db.insert(userTitles).values({ userId: "b", mediaType: "tv", tmdbId: 2, status: "watching", statusChangedAt: new Date() });
    await ep("b", 1, "B ep");
    await season("b", "B season");
    await ep("c", 1, "C ep");
    expect((await all()).map((i) => i.who.handle).sort()).toEqual(["h_b", "h_b", "h_b", "h_b", "h_c", "h_c"]);
    await muteFriend(db as never, "a", "h_b");
    expect((await all()).map((i) => i.who.handle)).toEqual(["h_c", "h_c"]);
    // someone else muting b changes nothing for me
    await muteFriend(db as never, "c", "h_b").catch(() => {}); // c isn't b's friend: refused, fine
    await unmuteFriend(db as never, "a", "h_b");
    expect((await all()).length).toBe(6);
  });

  it("“Show friends’ reviews in Activity” off: review text and every season / episode entry go; shelf moves and ratings stay", async () => {
    await db.insert(userTitles).values({ userId: "b", mediaType: "tv", tmdbId: 2, status: "watching", statusChangedAt: new Date(Date.now() - 60_000), review: "Loved it", reviewVisibility: "friends", reviewUpdatedAt: new Date() });
    await ep("c", 1, "C ep");
    await season("c", "C season");
    expect((await all()).map((i) => [i.who.handle, i.scope, i.kind]).sort()).toEqual([["h_b", "title", "review"], ["h_c", "episode", "review"], ["h_c", "season", "review"], ["h_c", "title", "shelf"]]);
    await setFeedFriendReviews(db as never, "a", false);
    const off = await all();
    expect(off.map((i) => [i.who.handle, i.scope, i.kind, i.review]).sort()).toEqual([["h_b", "title", "shelf", null], ["h_c", "title", "shelf", null]]);
    await setFeedFriendReviews(db as never, "a", true);
    expect(await all()).toHaveLength(4);
  });

  it("blocked people vanish (the friendship is gone), pages work across the merged sources", async () => {
    await ep("b", 1, "B ep");
    await blockUser(db as never, "a", "h_b");
    expect(await feed()).toEqual([]);
    // paging: 25 friends' episode entries over 25 shows come in 20 + 5, newest first
    await db.delete(userEpisodeRatings);
    for (let i = 0; i < 25; i++) {
      await mkShow(db, 100 + i, { name: `S${i}` });
      await seedSeasons(db, 100 + i, { 1: [day(-5)] });
      await ep("c", 1, `r${i}`, "friends", 100 + i);
      await db.update(userEpisodeRatings).set({ reviewUpdatedAt: new Date(Date.now() - i * 1000) }).where(eq(userEpisodeRatings.showId, 100 + i));
    }
    await db.delete(userTitles); // leave only the season / episode entries
    const p1 = await getActivity(db as never, "a", 1);
    const p2 = await getActivity(db as never, "a", 2);
    expect(p1.items).toHaveLength(20);
    expect(p1.hasMore).toBe(true);
    expect(p2.items).toHaveLength(5);
    expect(p2.hasMore).toBe(false);
    expect(p1.items[0].title).toBe("S0");
    expect(p2.items[4].title).toBe("S24");
  });
});
