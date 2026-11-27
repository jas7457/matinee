import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { readShowSeasons } from "../sync/tv-seasons";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { addDays, todayUS } from "./format";
import {
  getEpisodeReviewCounts,
  getEpisodeReviews,
  getMyEpisodeTakes,
  countMyReviews,
  countVisibleReviews,
  getMyReviews,
  getSeasonFriendAverages,
  getSeasonReviewCounts,
  getSeasonReviews,
  getVisibleReviewsForUser,
  rateEpisode,
  reviewEpisode,
  reviewSeason,
  REVIEWS_PAGE,
} from "./tv-reviews";
import { getShowProgress, TvError } from "./tv-watch";

const { userEpisodeRatings: er, userEpisodeWatches, userSeasonRatings, userSeasonReviews, userTitles, userSettings, friendships, userBlocks, showEpisodes, showSeasons, shows, movies } = schema;
const day = (n: number) => addDays(todayUS(), n);

let db: SyncDb;
const deps = { getSeasons: (d: never, id: number) => readShowSeasons(d, id) } as never;
const rate = (u: string, e: number, rating: number | null, season = 1) => rateEpisode(db as never, u, { showId: 1, season, episode: e, rating }, deps);
const review = (u: string, e: number, text: string, visibility?: string, season = 1) => reviewEpisode(db as never, u, { showId: 1, season, episode: e, text, visibility }, deps);
const seasonReview = (u: string, text: string, visibility?: string, season = 1) => reviewSeason(db as never, u, { showId: 1, season, text, visibility }, deps);
const watched = async (u: string) => (await db.select().from(userEpisodeWatches).where(eq(userEpisodeWatches.userId, u))).map((w) => `${w.seasonNumber}x${w.episodeNumber}`).sort();
const shelf = async (u: string) => (await db.select().from(userTitles).where(eq(userTitles.userId, u)))[0]?.status ?? null;

async function befriend(a: string, b: string) {
  await db.insert(friendships).values({ requesterId: a, addresseeId: b, status: "accepted" });
}
const setup = (id: string, over: Partial<typeof userSettings.$inferInsert> = {}) => db.insert(userSettings).values({ userId: id, handle: `h_${id}`, services: [], ...over }).onConflictDoUpdate({ target: userSettings.userId, set: { handle: `h_${id}`, ...over } });

beforeAll(async () => {
  db = await makeDb("tv-reviews");
});
beforeEach(async () => {
  for (const t of [er, userSeasonReviews, userSeasonRatings, userEpisodeWatches, userBlocks, friendships, userTitles, showEpisodes, showSeasons, shows, movies, userSettings, schema.user]) await db.delete(t);
  for (const u of ["a", "b", "c", "d", "e", "f"]) {
    await mkUser(db, u);
    await setup(u);
  }
  await mkShow(db, 1, { name: "Severance" });
  // S1: three aired. S2: one aired, one next week. Specials: one aired.
  await seedSeasons(db, 1, { 0: [day(-400)], 1: [day(-30), day(-23), day(-16)], 2: [day(-9), day(7)] });
  await mkShow(db, 2, { name: "Other" });
  await seedSeasons(db, 2, { 1: [day(-5)] });
});

describe("rating an episode", () => {
  it("also marks it watched (and puts the show on Watching); the rating is stored once per user and episode", async () => {
    expect(await rate("a", 2, 14)).toMatchObject({ rating: 14, mark: { changed: 1, shelf: "watching", shelfChanged: true } });
    expect(await watched("a")).toEqual(["1x2"]);
    expect(await shelf("a")).toBe("watching");
    await rate("a", 2, 18); // changing it
    const rows = await db.select().from(er);
    expect(rows.map((r) => [r.userId, r.episodeNumber, r.rating])).toEqual([["a", 2, 18]]);
  });

  it("clearing the rating keeps the episode watched and removes the row when there is no review", async () => {
    await rate("a", 1, 10);
    expect(await rate("a", 1, null)).toEqual({ rating: null, mark: null });
    expect(await db.select().from(er)).toHaveLength(0);
    expect(await watched("a")).toEqual(["1x1"]);
    // With a review the row stays.
    await rate("a", 1, 10);
    await review("a", 1, "Good");
    await rate("a", 1, null);
    expect((await db.select().from(er)).map((r) => [r.rating, r.review])).toEqual([[null, "Good"]]);
  });

  it("refuses unaired and unknown episodes without storing anything; bad ratings are validation errors", async () => {
    await expect(rate("a", 2, 10, 2)).rejects.toThrow(TvError); // S2 E2 airs next week
    await expect(rate("a", 9, 10)).rejects.toThrow(TvError);
    for (const bad of [0, 21, 3.5, "4", NaN]) await expect(rateEpisode(db as never, "a", { showId: 1, season: 1, episode: 1, rating: bad }, deps)).rejects.toThrow(ZodError);
    await expect(rateEpisode(db as never, "a", { showId: 0, season: 1, episode: 1, rating: 4 }, deps)).rejects.toThrow(ZodError);
    expect(await db.select().from(er)).toHaveLength(0);
    expect(await watched("a")).toEqual([]);
  });

  it("is per user: one user's rating never touches another's, and a smuggled userId is dropped", async () => {
    await rate("b", 1, 8);
    await rateEpisode(db as never, "a", { showId: 1, season: 1, episode: 1, rating: 20, userId: "b" }, deps);
    expect((await db.select().from(er)).map((r) => [r.userId, r.rating]).sort()).toEqual([["a", 20], ["b", 8]]);
    await rate("a", 1, null);
    expect((await db.select().from(er)).map((r) => [r.userId, r.rating])).toEqual([["b", 8]]);
  });
});

describe("reviewing an episode", () => {
  it("is cleaned plain text (controls, bidi overrides, markup stays literal), marks the episode watched and takes the user's default visibility", async () => {
    await setup("a", { defaultReviewVisibility: "public" });
    const r = await review("a", 3, "  Great\u0000 ep\u202E!  \n\n\n\n<script>alert(1)</script>  ");
    expect(r).toMatchObject({ review: "Great ep!\n\n<script>alert(1)</script>", visibility: "public" });
    const [row] = await db.select().from(er);
    expect(row).toMatchObject({ review: "Great ep!\n\n<script>alert(1)</script>", reviewVisibility: "public", rating: null });
    expect(await watched("a")).toEqual(["1x3"]);
    expect(await shelf("a")).toBe("watching");
  });

  it("an explicit visibility wins; editing keeps the review's own visibility; empty text deletes it", async () => {
    await review("a", 1, "First", "private");
    await review("a", 1, "Edited"); // no visibility: keeps private
    expect((await db.select().from(er))[0]).toMatchObject({ review: "Edited", reviewVisibility: "private" });
    await review("a", 1, "Edited", "friends");
    expect((await db.select().from(er))[0].reviewVisibility).toBe("friends");
    await review("a", 1, "   \n ");
    expect(await db.select().from(er)).toHaveLength(0);
    expect(await watched("a")).toEqual(["1x1"]); // deleting a review never unmarks
  });

  it("keeps the rating when the review goes", async () => {
    await rate("a", 1, 12);
    await review("a", 1, "Text");
    await review("a", 1, "");
    expect((await db.select().from(er)).map((r) => [r.rating, r.review])).toEqual([[12, null]]);
  });

  it("rejects bad visibility, too-long text, unaired episodes", async () => {
    await expect(review("a", 1, "x", "everyone")).rejects.toThrow(ZodError);
    await expect(review("a", 1, "x".repeat(5001))).rejects.toThrow(ZodError);
    await expect(review("a", 1, "x".repeat(20_001))).rejects.toThrow(ZodError);
    await expect(review("a", 2, "Nope", undefined, 2)).rejects.toThrow(TvError);
    await expect(reviewEpisode(db as never, "a", { showId: 1, season: 1, episode: 1, text: 5 }, deps)).rejects.toThrow(ZodError);
    expect(await db.select().from(er)).toHaveLength(0);
    expect((await review("a", 1, "x".repeat(5000))).review).toHaveLength(5000);
  });

  it("only the session user's row is written", async () => {
    await review("b", 1, "B's take", "public");
    await reviewEpisode(db as never, "a", { showId: 1, season: 1, episode: 1, text: "A's take", userId: "b" }, deps);
    expect((await db.select().from(er)).map((r) => [r.userId, r.review]).sort()).toEqual([["a", "A's take"], ["b", "B's take"]]);
    expect(await getMyEpisodeTakes(db as never, "a", 1, 1)).toEqual({ 1: expect.objectContaining({ review: "A's take" }) });
  });
});

describe("reviewing a season", () => {
  it("round trip: cleaned, default visibility, edit keeps visibility, empty deletes; stars are separate", async () => {
    await setup("a", { defaultReviewVisibility: "private" });
    expect(await seasonReview("a", " Bold\u202E season ")).toEqual({ review: "Bold season", visibility: "private" });
    expect((await seasonReview("a", "Edited")).visibility).toBe("private");
    expect((await seasonReview("a", "Edited", "public")).visibility).toBe("public");
    expect(await db.select().from(userSeasonRatings)).toHaveLength(0);
    expect(await seasonReview("a", "")).toMatchObject({ review: null });
    expect(await db.select().from(userSeasonReviews)).toHaveLength(0);
  });

  it("only seasons that have aired; bad input is refused; per user", async () => {
    await expect(seasonReview("a", "Soon", undefined, 3)).rejects.toThrow(TvError); // no such season
    await expect(reviewSeason(db as never, "a", { showId: 1, season: 0, text: "Specials" }, deps)).rejects.toThrow(ZodError); // seasons start at 1, like the stars
    await expect(seasonReview("a", "x", "all")).rejects.toThrow(ZodError);
    await expect(seasonReview("a", "x".repeat(5001))).rejects.toThrow(ZodError);
    await seasonReview("b", "B");
    await reviewSeason(db as never, "a", { showId: 1, season: 1, text: "A", userId: "b" }, deps);
    expect((await db.select().from(userSeasonReviews)).map((r) => [r.userId, r.review]).sort()).toEqual([["a", "A"], ["b", "B"]]);
  });
});

describe("what a viewer may read of others' reviews", () => {
  beforeEach(async () => {
    await befriend("a", "b");
    await befriend("a", "c");
    // a's friends: b, c. d is a stranger, e is blocked by a, f is a friend of nobody.
    await db.insert(userBlocks).values({ blockerId: "a", blockedId: "e" });
    await review("b", 2, "b: friends", "friends");
    await review("c", 2, "c: private", "private");
    await review("d", 2, "d: public", "public");
    await review("e", 2, "e: blocked public", "public");
    await review("f", 2, "f: stranger friends-only", "friends");
    await review("b", 3, "b: ep3 friends", "friends");
    await review("a", 2, "a: mine", "public");
  });

  it("friends' (friends + public) and public reviews, never private, never blocked people, never strangers' friends-only, never my own", async () => {
    const cards = await getEpisodeReviews(db as never, "a", 1, 1, 2);
    expect(cards.map((c) => [c.who.handle, c.friend, c.review])).toEqual([["h_b", true, "b: friends"], ["h_d", false, "d: public"]]);
    expect(await getEpisodeReviewCounts(db as never, "a", 1, 1)).toEqual({ 2: { total: 2, friends: 1 }, 3: { total: 1, friends: 1 } });
  });

  it("a stranger reads public ones only; a blocked person reads nothing of the blocker's world either way", async () => {
    expect((await getEpisodeReviews(db as never, "f", 1, 1, 2)).map((c) => c.review).sort()).toEqual(["a: mine", "d: public", "e: blocked public"]);
    // e is blocked by a: a's public review is hidden from e as well, and nothing friends-only or private shows.
    expect((await getEpisodeReviews(db as never, "e", 1, 1, 2)).map((c) => c.review)).toEqual(["d: public"]);
  });

  it("signed out: nothing (public means signed in)", async () => {
    expect(await getEpisodeReviews(db as never, null, 1, 1, 2)).toEqual([]);
    expect(await getEpisodeReviewCounts(db as never, null, 1, 1)).toEqual({});
    expect(await getSeasonReviews(db as never, null, 1, 1)).toEqual([]);
    expect(await getSeasonReviewCounts(db as never, null, 1)).toEqual({});
    expect(await getSeasonFriendAverages(db as never, null, 1)).toEqual({});
  });

  it("a rating shows beside a review only when the author lets that viewer see ratings", async () => {
    await rate("b", 2, 16);
    await rate("d", 2, 12);
    await setup("b", { shelvesVisibility: "private" });
    await setup("d", { shelvesVisibility: "friends" }); // a stranger to a: friends-only ratings are hidden
    const cards = await getEpisodeReviews(db as never, "a", 1, 1, 2);
    expect(cards.map((c) => [c.who.handle, c.rating])).toEqual([["h_b", null], ["h_d", null]]);
    await setup("b", { shelvesVisibility: "friends" });
    await setup("d", { shelvesVisibility: "public" });
    expect((await getEpisodeReviews(db as never, "a", 1, 1, 2)).map((c) => [c.who.handle, c.rating])).toEqual([["h_b", 16], ["h_d", 12]]);
  });

  it("season reviews follow the same rules and carry the author's stars", async () => {
    await seasonReview("b", "b season", "friends");
    await seasonReview("c", "c season", "private");
    await seasonReview("d", "d season", "public");
    await seasonReview("e", "e season", "public");
    await db.insert(userSeasonRatings).values({ userId: "b", showId: 1, seasonNumber: 1, rating: 18 });
    const cards = await getSeasonReviews(db as never, "a", 1, 1);
    expect(cards.map((c) => [c.who.handle, c.friend, c.rating, c.review])).toEqual([["h_b", true, 18, "b season"], ["h_d", false, null, "d season"]]);
    expect(await getSeasonReviewCounts(db as never, "a", 1)).toEqual({ 1: { total: 2, friends: 1 } });
  });

  it("a person without a handle (no profile) is never shown", async () => {
    await db.update(userSettings).set({ handle: null }).where(eq(userSettings.userId, "d"));
    expect((await getEpisodeReviews(db as never, "a", 1, 1, 2)).map((c) => c.who.handle)).toEqual(["h_b"]);
  });
});

describe("friends' average for a season", () => {
  const stars = (u: string, season: number, rating: number) => db.insert(userSeasonRatings).values({ userId: u, showId: 1, seasonNumber: season, rating });
  beforeEach(async () => {
    await befriend("a", "b");
    await befriend("a", "c");
    await befriend("a", "f");
  });

  it("needs at least 2 friends; averages in stars to one decimal", async () => {
    await stars("b", 1, 18);
    expect(await getSeasonFriendAverages(db as never, "a", 1)).toEqual({});
    await stars("c", 1, 13);
    expect(await getSeasonFriendAverages(db as never, "a", 1)).toEqual({ 1: { stars: 3.9, count: 2 } });
    await stars("b", 2, 10);
    expect((await getSeasonFriendAverages(db as never, "a", 1))[2]).toBeUndefined();
  });

  it("ignores strangers, blocked friends, my own rating and friends who keep their ratings to themselves", async () => {
    await stars("b", 1, 16);
    await stars("c", 1, 20);
    await stars("d", 1, 4); // not a friend
    await stars("a", 1, 4); // me
    await setup("f", { shelvesVisibility: "private" });
    await stars("f", 1, 4);
    expect(await getSeasonFriendAverages(db as never, "a", 1)).toEqual({ 1: { stars: 4.5, count: 2 } });
    await db.insert(userBlocks).values({ blockerId: "a", blockedId: "c" });
    expect(await getSeasonFriendAverages(db as never, "a", 1)).toEqual({}); // only b is left
  });
});

describe("the unified review lists", () => {
  beforeEach(async () => {
    await db.insert(movies).values({ tmdbId: 500, title: "A Movie", sortTitle: "a movie" } as never);
    const at = (n: number) => new Date(Date.now() - n * 60_000);
    await db.insert(userTitles).values({ userId: "a", mediaType: "movie", tmdbId: 500, status: "watched", rating: 16, review: "Movie review", reviewVisibility: "public", reviewCreatedAt: at(5), reviewUpdatedAt: at(5) });
    await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 1, status: "watching", rating: 12, review: "Show review", reviewVisibility: "friends", reviewCreatedAt: at(4), reviewUpdatedAt: at(4) });
    await db.insert(userTitles).values({ userId: "a", mediaType: "movie", tmdbId: 501, status: "watched", rating: 10 }).catch(() => {}); // rated, no review: not listed
    await db.insert(userSeasonRatings).values({ userId: "a", showId: 1, seasonNumber: 1, rating: 14 });
    await db.insert(userSeasonReviews).values({ userId: "a", showId: 1, seasonNumber: 1, review: "Season review", reviewVisibility: "private", reviewUpdatedAt: at(3) });
    await rate("a", 2, 20);
    await db.update(er).set({ review: "Episode review", reviewVisibility: "friends", reviewCreatedAt: at(2), reviewUpdatedAt: at(2) }).where(eq(er.userId, "a"));
    await rate("a", 3, 8); // rated only: not a review
  });

  it("my reviews: every kind, newest first, all visibilities, with the label, rating, visibility and link", async () => {
    const { items, hasMore } = await getMyReviews(db as never, "a");
    expect(hasMore).toBe(false);
    expect(items.map((i) => [i.kind, i.title, i.label, i.rating, i.visibility, i.href, i.review])).toEqual([
      ["episode", "Severance", "S1 E2 · Ep 1x2", 20, "friends", "/tv/1?season=1#seasons", "Episode review"],
      ["season", "Severance", "Season 1", 14, "private", "/tv/1?season=1#seasons", "Season review"],
      ["tv", "Severance", null, 12, "friends", "/tv/1", "Show review"],
      ["movie", "A Movie", null, 16, "public", "/movie/500", "Movie review"],
    ]);
    expect(items.every((i) => i.at instanceof Date)).toBe(true);
  });

  it("filters by kind and pages", async () => {
    expect((await getMyReviews(db as never, "a", { kind: "season" })).items.map((i) => i.kind)).toEqual(["season"]);
    expect((await getMyReviews(db as never, "a", { kind: "movie" })).items.map((i) => i.title)).toEqual(["A Movie"]);
    for (let n = 4; n <= REVIEWS_PAGE + 3; n++) {
      await mkShow(db, 100 + n);
      await db.insert(userTitles).values({ userId: "a", mediaType: "tv", tmdbId: 100 + n, status: "watched", review: `r${n}`, reviewVisibility: "private", reviewCreatedAt: new Date(Date.now() - n * 1000), reviewUpdatedAt: new Date(Date.now() - n * 1000) });
    }
    const p1 = await getMyReviews(db as never, "a", { kind: "tv" });
    expect(p1.items).toHaveLength(REVIEWS_PAGE);
    expect(p1.hasMore).toBe(true);
    const p2 = await getMyReviews(db as never, "a", { kind: "tv", page: 2 });
    expect(p2.items).toHaveLength(1);
    expect(p2.hasMore).toBe(false);
    expect(new Set([...p1.items, ...p2.items].map((i) => i.tmdbId)).size).toBe(REVIEWS_PAGE + 1);
    await expect(getMyReviews(db as never, "a", { page: 0 })).rejects.toThrow(ZodError);
    await expect(getMyReviews(db as never, "a", { kind: "everything" as never })).rejects.toThrow(ZodError);
  });

  it("only ever the given user's own reviews", async () => {
    expect((await getMyReviews(db as never, "b")).items).toEqual([]);
  });

  it("counts per kind match the lists (mine: all visibilities; a viewer's: what they may read; blocked: nothing)", async () => {
    expect(await countMyReviews(db as never, "a")).toEqual({ all: 4, movie: 1, tv: 1, season: 1, episode: 1 });
    expect(await countMyReviews(db as never, "b")).toEqual({ all: 0, movie: 0, tv: 0, season: 0, episode: 0 });
    await befriend("a", "b");
    await db.insert(userBlocks).values({ blockerId: "e", blockedId: "a" });
    expect(await countVisibleReviews(db as never, "b", "a")).toEqual({ all: 3, movie: 1, tv: 1, season: 0, episode: 1 });
    expect(await countVisibleReviews(db as never, "d", "a")).toEqual({ all: 1, movie: 1, tv: 0, season: 0, episode: 0 });
    expect(await countVisibleReviews(db as never, "e", "a")).toEqual({ all: 0, movie: 0, tv: 0, season: 0, episode: 0 });
    expect(await countVisibleReviews(db as never, "a", "a")).toMatchObject({ all: 4 });
    for (const v of ["b", "d", "a"]) expect((await countVisibleReviews(db as never, v, "a")).all).toBe((await getVisibleReviewsForUser(db as never, v, "a")).items.length);
  });

  it("edit and delete through the writers only touch the writer's own row", async () => {
    await review("b", 2, "B's own take", "public");
    await review("a", 2, "A edited", "public");
    expect((await getMyReviews(db as never, "a", { kind: "episode" })).items.map((i) => i.review)).toEqual(["A edited"]);
    expect((await getMyReviews(db as never, "b", { kind: "episode" })).items.map((i) => i.review)).toEqual(["B's own take"]);
    await review("b", 2, "");
    expect((await getMyReviews(db as never, "b", { kind: "episode" })).items).toEqual([]);
    expect((await getMyReviews(db as never, "a", { kind: "episode" })).items).toHaveLength(1);
    // an episode's still travels with the row
    await db.update(showEpisodes).set({ stillPath: "/still.jpg" }).where(eq(showEpisodes.episodeNumber, 2));
    expect((await getMyReviews(db as never, "a", { kind: "episode" })).items[0].stillPath).toBe("/still.jpg");
    await seasonReview("a", "");
    expect((await getMyReviews(db as never, "a", { kind: "season" })).items).toEqual([]);
  });

  it("someone else's reviews as a viewer: friends see friends + public, strangers public only, blocked nobody, the author everything; ratings follow the shelves' visibility", async () => {
    await befriend("a", "b");
    await db.insert(userBlocks).values({ blockerId: "e", blockedId: "a" });
    const kinds = async (v: string) => (await getVisibleReviewsForUser(db as never, v, "a")).items.map((i) => i.kind);
    expect(await kinds("b")).toEqual(["episode", "tv", "movie"]);
    expect(await kinds("d")).toEqual(["movie"]);
    expect(await kinds("e")).toEqual([]);
    expect(await kinds("a")).toEqual(["episode", "season", "tv", "movie"]);
    expect((await getVisibleReviewsForUser(db as never, "b", "a")).items.map((i) => i.rating)).toEqual([20, 12, 16]);
    await setup("a", { shelvesVisibility: "private" });
    expect((await getVisibleReviewsForUser(db as never, "b", "a")).items.map((i) => i.rating)).toEqual([null, null, null]);
    expect((await getVisibleReviewsForUser(db as never, "a", "a")).items.map((i) => i.rating)).toEqual([20, 14, 12, 16]);
    expect((await getVisibleReviewsForUser(db as never, "b", "a", { kind: "episode" })).items).toHaveLength(1);
  });
});

describe("rating an episode is progress-aware", () => {
  it("the show moves to Watched when everything aired has been rated or reviewed on an ended show", async () => {
    await db.update(shows).set({ status: "Ended" }).where(eq(shows.tmdbId, 2));
    await rateEpisode(db as never, "a", { showId: 2, season: 1, episode: 1, rating: 16 }, deps);
    expect(await shelf("a")).toBe("watched");
    const p = await getShowProgress(db as never, "a", 2);
    expect(p).toMatchObject({ complete: true, watched: 1 });
  });
});
