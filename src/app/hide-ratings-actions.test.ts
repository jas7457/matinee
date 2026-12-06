/**
 * "Hide ratings": the server actions the browser calls (endless scroll, search "load more", the Seasons section, review lists) read the
 * SESSION user's setting and leave scores, stars and other people's reviews out of their answers, whatever the request asks for. PGlite.
 */
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ ip: "9.9.9.9", db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, hits: [] as unknown[] }));
vi.mock("@/lib/country-db", () => ({ getCountry: async () => "US" }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": `${h.ip}` }) }));
vi.mock("@/sync/tv-ondemand", () => ({ ensureShowBudgeted: async () => "ok" }));
vi.mock("@/lib/tmdb-search", () => ({ searchMovies: async () => ({ results: h.hits, page: 2, totalPages: 3, totalResults: 40 }), searchTv: async () => ({ results: [], page: 2, totalPages: 2, totalResults: 0 }), searchPeople: async () => ({ results: [], page: 2, totalPages: 2, totalResults: 0 }) }));

import { addDays, todayUS } from "@/lib/format";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import type { SyncDb } from "@/sync/run";
import { loadMoreMovies, loadMoreShows } from "./actions";
import { loadReviewsPageAction } from "./review-actions";
import { loadMoreSearch } from "./search/actions";
import { loadReviewsAction, loadSeasonAction } from "./tv-actions";

const { userSettings, friendships, userTitles, movies, ratings, showRatings, showEpisodes, userEpisodeRatings } = schema;
const day = (n: number) => addDays(todayUS(), n);

let db: SyncDb;
const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
const dump = (x: unknown) => JSON.stringify(x);
/** No score of any shape: card ScoreViews, MDBList columns, IMDb episode ratings, flat Tomatometer fields, people rows' {rt, imdb}, carousel score text. */
const noScoreFields = (x: unknown) => {
  const j = dump(x);
  for (const re of [/"value":\d/, /"imdbRating":\d/, /"imdbAvg":\d/, /"friendAvg":\{/, /"tomatometer":\d/, /"rt":\d/, /"imdb":\d/, /"score":\{[^}]*"text"/]) expect(j).not.toMatch(re);
};

beforeAll(async () => {
  db = await makeDb("hide-ratings-actions");
  h.db = db;
  for (const u of ["hid", "open", "fr"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `h_${u}`, shelvesVisibility: "friends", hideRatings: u === "hid" });
  }
  for (const f of ["hid", "open"]) await db.insert(friendships).values({ requesterId: f, addresseeId: "fr", status: "accepted" });
  for (const id of [10, 11]) {
    await db.insert(movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, homeReleaseDate: `2026-03-0${id - 9}`, firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en" });
    await db.insert(ratings).values({ movieId: id, rtCritic: 91, rtCriticCount: 200, rtAudience: 86, rtAudienceCount: 9000, imdbRating: 8.7, imdbVotes: 90000 });
  }
  await mkShow(db, 20, { originalLanguage: "en", isListed: true, isAvailable: true, latestSeasonAirDate: day(-30), firstAirDate: day(-100) });
  await db.insert(showRatings).values({ showId: 20, rtCritic: 93, rtCriticCount: 100, rtAudience: 80, rtAudienceCount: 4000, imdbRating: 8.9, imdbVotes: 70000 });
  await seedSeasons(db, 20, { 1: [day(-100), day(-93)] });
  await db.update(showEpisodes).set({ imdbRating: 9.1 }).where(eq(showEpisodes.showId, 20));
  const at = new Date();
  await db.insert(userTitles).values([
    { userId: "fr", mediaType: "movie", tmdbId: 10, status: "watched", rating: 19, ratedAt: at, review: "Loved the twist", reviewVisibility: "public", reviewUpdatedAt: at, statusChangedAt: at, addedAt: at, watchedAt: at },
    { userId: "hid", mediaType: "movie", tmdbId: 10, status: "watched", rating: 15, ratedAt: at, review: "my own take", reviewVisibility: "private", reviewUpdatedAt: at, statusChangedAt: at, addedAt: at, watchedAt: at },
  ]);
  await db.insert(userEpisodeRatings).values({ userId: "fr", showId: 20, seasonNumber: 1, episodeNumber: 1, rating: 20, ratedAt: at, review: "Best episode ever", reviewVisibility: "friends", reviewUpdatedAt: at });
});
beforeEach(() => {
  h.ip = `9.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; // each test is its own client (per-IP brakes)
  as(null);
});

describe("Hide ratings: server actions", () => {
  it("loadMoreMovies / loadMoreShows: no scores for a spoiler-free session, even when the params ask for a score sort and minimums; others still get them", async () => {
    const ask = { sort: "tomatometer", rt: "50", imdb: "5" };
    as("hid");
    const m = await loadMoreMovies(ask, 0);
    expect(m.items.map((x) => x.tmdbId).sort()).toEqual([10, 11]); // not filtered by the score minimums
    noScoreFields(m);
    const s = await loadMoreShows({ sort: "imdb", rt: "50" }, 0);
    expect(s.items.map((x) => x.tmdbId)).toEqual([20]);
    noScoreFields(s);
    as("open");
    expect(dump(await loadMoreMovies({}, 0))).toMatch(/"value":91/);
    expect(dump(await loadMoreShows({}, 0))).toMatch(/"value":93/);
    as(null);
    expect(dump(await loadMoreMovies({}, 0))).toMatch(/"value":91/); // signed out: scores
  });

  it("loadMoreMovies / loadMoreShows: the new \"Most reviewed\" sort works for a spoiler-free session and orders by the review count", async () => {
    await db.update(ratings).set({ imdbVotes: 5, rtAudienceCount: 1 }).where(eq(ratings.movieId, 10));
    await db.update(ratings).set({ imdbVotes: null, rtAudienceCount: 700000 }).where(eq(ratings.movieId, 11)); // falls back to the audience count
    as("hid");
    expect((await loadMoreMovies({ sort: "reviews" }, 0)).items.map((x) => x.tmdbId)).toEqual([11, 10]);
    expect((await loadMoreMovies({ sort: "reviews" }, 0, "theaters")).items).toBeDefined();
    as("open");
    expect((await loadMoreMovies({ sort: "reviews" }, 0)).items.map((x) => x.tmdbId)).toEqual([11, 10]);
    // TV: the same sort on showRatings (IMDb votes, else the audience count)
    await mkShow(db, 21, { originalLanguage: "en", isListed: true, isAvailable: true, latestSeasonAirDate: day(-10), firstAirDate: day(-50) });
    await db.insert(showRatings).values({ showId: 21, imdbVotes: null, rtAudience: 80, rtAudienceCount: 900000 });
    expect((await loadMoreShows({ sort: "reviews" }, 0)).items.map((x) => x.tmdbId)).toEqual([21, 20]);
    await db.update(showRatings).set({ rtAudienceCount: 600 }).where(eq(showRatings.showId, 21));
    expect((await loadMoreShows({ sort: "reviews" }, 0)).items.map((x) => x.tmdbId)).toEqual([20, 21]);
    await db.delete(showRatings).where(eq(showRatings.showId, 21));
    await db.delete(schema.shows).where(eq(schema.shows.tmdbId, 21));
    await db.update(ratings).set({ imdbVotes: 90000, rtAudienceCount: 9000 }).where(eq(ratings.movieId, 10));
    await db.update(ratings).set({ imdbVotes: 90000, rtAudienceCount: 9000 }).where(eq(ratings.movieId, 11));
  });

  it("loadMoreSearch: a movie we know has no scores for a spoiler-free session; TMDB-only cards neither", async () => {
    h.hits = [{ id: 10, title: "Movie 10", releaseDate: "2026-03-01", posterPath: null }, { id: 9999, title: "Elsewhere", releaseDate: "2020-01-01", posterPath: null }];
    as("hid");
    const r = await loadMoreSearch("movie", "movie", 2);
    expect(r.movies).toHaveLength(2);
    noScoreFields(r);
    for (const c of r.movies) expect([c.item.tomatometer.hidden, c.item.imdb.hidden]).toEqual([true, true]);
    as("open");
    expect(dump(await loadMoreSearch("movie", "movie", 2))).toMatch(/"value":91/);
  });

  it("loadSeasonAction: no IMDb episode ratings for a spoiler-free session; the same call for others has them", async () => {
    as("hid");
    const r = await loadSeasonAction({ showId: 20, season: 1 });
    expect(r.ok && r.episodes.length).toBe(2);
    noScoreFields(r);
    expect(dump(r)).not.toMatch(/9\.1/);
    as("open");
    expect(dump(await loadSeasonAction({ showId: 20, season: 1 }))).toMatch(/9\.1/);
    as(null);
    expect(dump(await loadSeasonAction({ showId: 20, season: 1 }))).toMatch(/9\.1/);
  });

  it("loadReviewsAction: nobody else's episode review for a spoiler-free session", async () => {
    as("hid");
    expect(await loadReviewsAction({ showId: 20, season: 1, episode: 1 })).toEqual({ ok: true, cards: [] });
    expect(await loadReviewsAction({ showId: 20, season: 1 })).toEqual({ ok: true, cards: [] });
    as("open");
    const open = await loadReviewsAction({ showId: 20, season: 1, episode: 1 });
    expect(open.ok && open.cards.map((c) => c.review)).toEqual(["Best episode ever"]);
  });

  it("loadReviewsPageAction: somebody else's reviews are an empty page for a spoiler-free session; my own stay", async () => {
    as("hid");
    expect(await loadReviewsPageAction({ kind: "all", page: 1, handle: "h_fr" })).toEqual({ ok: true, items: [], hasMore: false });
    const mine = await loadReviewsPageAction({ kind: "all", page: 1, handle: "h_hid" });
    expect(mine.ok && mine.items.map((i) => i.review)).toEqual(["my own take"]);
    const mine2 = await loadReviewsPageAction({ kind: "all", page: 1 });
    expect(mine2.ok && mine2.items).toHaveLength(1);
    // a stranger / unknown handle is still "not found", not an empty page
    expect(await loadReviewsPageAction({ kind: "all", page: 1, handle: "nobody_here" })).toMatchObject({ ok: false });
    as("open");
    const theirs = await loadReviewsPageAction({ kind: "all", page: 1, handle: "h_fr" });
    expect(theirs.ok && theirs.items.map((i) => i.review)).toContain("Loved the twist");
  });
});
