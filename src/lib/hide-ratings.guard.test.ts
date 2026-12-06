/**
 * The guard test of "Hide ratings" (spoiler-free browsing): with the setting on, none of the score fields, other people's stars or their
 * review text may come out of the data layer (so they can never be rendered or sent to the browser), whatever the URL, a saved default or
 * a smart list asks for. Runs on PGlite with every kind of rating present, and checks the serialized result (what the RSC payload carries).
 */
import { beforeAll, describe, expect, it } from "vitest";
import * as s from "../db/schema";
import type { SyncDb } from "../sync/run";
import { makeDb, mkShow, mkUser, seedSeasons } from "../test/tv-helpers";
import { addDays, todayUS } from "./format";
import { loadActivity, hydrateActivity } from "./activity";
import { loadHideRatings } from "./hide-ratings-load";
import { getSimilarMovies, getMovieDetail, getMoviesByIds, queryMovies } from "./movies-query";
import { applyHideRatings, DEFAULT_FILTERS, DEFAULT_THRESHOLDS, parseFilters } from "./movie-filters";
import { listNotifications } from "./notifications";
import { loadSections, getFriendsPicks } from "./home-sections-data";
import { getActivity, getFriendsOnTitle } from "./social-queries";
import { DEFAULT_SHOW_FILTERS, parseShowFilters } from "./show-filters";
import { getShowDetail, getShowsByIds, queryShows } from "./shows-query";
import { getSeasonUI, getTrackingData } from "./tv-ui-queries";
import { getEpisodeReviews, getSeasonReviews } from "./tv-reviews";
import { getSeasonEpisodes, getShowProgress } from "./tv-watch";
import { saveSettings } from "./profile";
import { updateViewParams, createView } from "./saved-views";
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const { movies, ratings, showRatings, userTitles, userSettings, friendships, notifications, userEpisodeRatings, userSeasonRatings, showEpisodes, savedViews } = s;
const today = todayUS();
const day = (n: number) => addDays(today, n);

let db: SyncDb;
const HIDE = true;

/** Numbers that must never appear as a score in what a spoiler-free user is sent. */
const dump = (x: unknown) => JSON.stringify(x);
const noScoreFields = (x: unknown) => {
  const j = dump(x);
  // A ScoreView with a number in it, or the MDBList-only fields.
  expect(j).not.toMatch(/"value":\d/);
  expect(j).not.toMatch(/"imdbRating":\d/);
  expect(j).not.toMatch(/"imdbAvg":\d/);
  expect(j).not.toMatch(/"friendAvg":\{/);
  // Flat fields (a carousel / list row's `tomatometer: 91`), a person row's `{ rt, imdb }`, and the carousel chip's `score.text`.
  expect(j).not.toMatch(/"tomatometer":\d/);
  expect(j).not.toMatch(/"(rt|imdb)":\d/);
  expect(j).not.toMatch(/"score":\{[^}]*"text"/);
};

beforeAll(async () => {
  db = await makeDb("hide-ratings");
  for (const u of ["me", "fr"]) {
    await mkUser(db, u);
    await db.insert(userSettings).values({ userId: u, handle: `h_${u}`, shelvesVisibility: "friends" }).onConflictDoNothing();
  }
  await db.update(userSettings).set({ hideRatings: true }).where(eq(userSettings.userId, "me"));
  await db.insert(friendships).values({ requesterId: "me", addresseeId: "fr", status: "accepted" });
  // Two movies with every kind of score; one listed, available show with scores and IMDb episode ratings.
  for (const [id, rt, imdb] of [[10, 91, 8.7], [11, 55, 6.1], [12, 72, 7.2], [13, 63, 6.6]] as const) {
    await db.insert(movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, homeReleaseDate: `2026-03-${id}`, firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en", imdbId: "tt1234567" });
    await db.insert(ratings).values({ movieId: id, rtCritic: rt, rtCriticCount: 200, rtAudience: rt - 5, rtAudienceCount: 9000, imdbRating: imdb, imdbVotes: 90000, metacritic: 77, metacriticCount: 30, letterboxd: 4.1, letterboxdVotes: 5000, rtUrl: "/m/secret" });
  }
  await mkShow(db, 20, { originalLanguage: "en", isListed: true, isAvailable: true, latestSeasonAirDate: day(-30), imdbId: "tt7654321" });
  await db.insert(showRatings).values({ showId: 20, rtCritic: 93, rtCriticCount: 100, rtAudience: 80, rtAudienceCount: 4000, imdbRating: 8.9, imdbVotes: 70000, metacritic: 80, rtUrl: "/tv/secret" });
  await seedSeasons(db, 20, { 1: [day(-100), day(-93), day(-86)] });
  await db.update(showEpisodes).set({ imdbRating: 9.1, imdbId: "tt9999991" }).where(eq(showEpisodes.showId, 20));
  // The friend's shelf, rating and review of each; the friend's episode / season ratings and a review.
  const at = new Date();
  await db.insert(userTitles).values([
    { userId: "fr", mediaType: "movie", tmdbId: 10, status: "watched", rating: 19, ratedAt: at, review: "Loved the ending twist", reviewVisibility: "friends", reviewUpdatedAt: at, statusChangedAt: at, addedAt: at, watchedAt: at },
    { userId: "fr", mediaType: "movie", tmdbId: 11, status: "watched", rating: 18, ratedAt: at, statusChangedAt: at, addedAt: at, watchedAt: at },
    { userId: "fr", mediaType: "tv", tmdbId: 20, status: "watching", rating: 17, ratedAt: at, statusChangedAt: at, addedAt: at },
    { userId: "me", mediaType: "movie", tmdbId: 10, status: "watched", rating: 15, ratedAt: at, review: "my own take", reviewVisibility: "private", reviewUpdatedAt: at, statusChangedAt: at, addedAt: at, watchedAt: at },
  ]);
  await db.insert(userEpisodeRatings).values({ userId: "fr", showId: 20, seasonNumber: 1, episodeNumber: 1, rating: 20, ratedAt: at, review: "Best episode ever", reviewVisibility: "friends", reviewUpdatedAt: at });
  await db.insert(userSeasonRatings).values({ userId: "fr", showId: 20, seasonNumber: 1, rating: 19, ratedAt: at });
});

describe("Hide ratings: the data layer never returns a score", () => {
  it("setting: off by default, saved with the Browsing page's fields, read back", async () => {
    expect(await loadHideRatings(db as never, "fr")).toBe(false);
    expect(await loadHideRatings(db as never, "me")).toBe(true);
    expect(await loadHideRatings(db as never, "nobody")).toBe(false);
    expect((await saveSettings(db as never, "fr", { hideRatings: true })).ok).toBe(true);
    expect(await loadHideRatings(db as never, "fr")).toBe(true);
    // Saving another page's fields leaves it alone; false turns it off.
    expect((await saveSettings(db as never, "fr", { services: ["netflix"] })).ok).toBe(true);
    expect(await loadHideRatings(db as never, "fr")).toBe(true);
    expect((await saveSettings(db as never, "fr", { hideRatings: false })).ok).toBe(true);
    expect(await loadHideRatings(db as never, "fr")).toBe(false);
    expect((await saveSettings(db as never, "fr", { hideRatings: "yes" })).ok).toBe(false);
  });

  it("browse lists: cards carry no score, even when the URL asks for a score sort and a minimum; the list is still full", async () => {
    const asked = parseFilters({ sort: "tomatometer", rt: "95", imdb: "9" });
    const open = await queryMovies(db as never, asked, { country: "US" });
    expect(open.items.map((m) => m.tmdbId)).toEqual([]); // the minimums do filter when ratings are visible
    const f = applyHideRatings(asked, HIDE);
    const page = await queryMovies(db as never, f, { country: "US" });
    expect(page.items.map((m) => m.tmdbId)).toEqual([13, 12, 11, 10]); // newest first (the score sort fell back), nobody filtered out
    for (const m of page.items) expect([m.tomatometer.hidden, m.popcornmeter.hidden, m.imdb.hidden]).toEqual([true, true, true]);
    noScoreFields(page);
    // control: with ratings visible the same query does carry them
    expect(dump(await queryMovies(db as never, DEFAULT_FILTERS, { country: "US" }))).toMatch(/"value":91/);
  });

  it("by ids (series, lists, library, person pages, similar): hidden too", async () => {
    const f = applyHideRatings(DEFAULT_FILTERS, HIDE);
    noScoreFields(await getMoviesByIds(db as never, [10, 11], f, { country: "US" }));
    noScoreFields(await getSimilarMovies(db as never, { tmdbId: 10, originalLanguage: "en", genreIds: [] }, { recommended: [11], similar: [] }, f, "US"));
  });

  it("the movie page: scores, Metacritic, Letterboxd and the Rotten Tomatoes link are gone", async () => {
    const d = await getMovieDetail(db as never, 10, applyHideRatings(DEFAULT_FILTERS, HIDE), "US");
    expect(d).toMatchObject({ metacritic: { value: null, count: null }, letterboxd: { value: null, count: null }, rtUrl: null });
    noScoreFields(d);
    expect(dump(d)).not.toContain("/m/secret");
    expect(dump(d)).not.toMatch(/"(value|count)":(77|4\.1|30|5000)/);
    expect(dump(await getMovieDetail(db as never, 10, DEFAULT_FILTERS, "US"))).toContain("/m/secret");
  });

  it("TV: list, detail and by-ids carry no score either", async () => {
    const f = applyHideRatings(parseShowFilters({ sort: "imdb", imdb: "9.5" }), HIDE);
    const page = await queryShows(db as never, f, "now", 1, { country: "US" });
    expect(page.items.map((x) => x.tmdbId)).toEqual([20]);
    noScoreFields(page);
    const d = await getShowDetail(db as never, 20, applyHideRatings(DEFAULT_SHOW_FILTERS, HIDE), "US", { fetchIfMissing: false });
    noScoreFields(d);
    expect(d).toMatchObject({ metacritic: { value: null, count: null }, rtUrl: null });
    noScoreFields(await getShowsByIds(db as never, [20], applyHideRatings(DEFAULT_SHOW_FILTERS, HIDE), { country: "US" }));
    expect(dump(await getShowDetail(db as never, 20, DEFAULT_SHOW_FILTERS, "US", { fetchIfMissing: false }))).toMatch(/"value":93/);
  });

  it("episode ratings and season averages: gone from the progress, the seasons and every episode", async () => {
    const shown = await getShowProgress(db as never, "me", 20, { hideRatings: false });
    expect(shown.seasons[0].imdbAvg).toBe(9.1);
    const p = await getShowProgress(db as never, "me", 20, { hideRatings: true });
    expect(p.seasons.every((x) => x.imdbAvg === null)).toBe(true);
    const eps = await getSeasonEpisodes(db as never, "me", 20, 1, new Date(), { hideRatings: true });
    expect(eps.every((e) => e.imdbRating === null && e.imdbId === null)).toBe(true);
    expect((await getSeasonEpisodes(db as never, "me", 20, 1))[0].imdbRating).toBe(9.1);
    const data = await getTrackingData(db as never, "me", 20, { hideRatings: true });
    noScoreFields(data);
    expect(data.seasons[0].friendAvg ?? null).toBeNull();
    expect(data.seasons[0].reviews ?? null).toBeNull();
    const ui = await getSeasonUI(db as never, "me", 20, 1, new Date(), { hideRatings: true });
    noScoreFields(ui);
    expect(ui.every((e) => !e.reviews)).toBe(true);
    // the friend's season rating / episode review exist and are visible without the setting
    expect((await getEpisodeReviews(db as never, "me", 20, 1, 1)).length).toBe(1);
    expect((await getSeasonReviews(db as never, "me", 20, 1)).length).toBe(0);
  });
});

describe("Hide ratings: other people's stars and reviews", () => {
  it("the movie / show page's Friends: who has it and on which shelf, no stars, no review, no average", async () => {
    const open = await getFriendsOnTitle(db as never, "me", 10);
    expect(open.entries[0]).toMatchObject({ rating: 19, review: "Loved the ending twist" });
    const r = await getFriendsOnTitle(db as never, "me", 10, "movie", { hideRatings: true });
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ handle: "h_fr", status: "watched", rating: null, review: null, reviewAt: null });
    expect(r.average).toBeNull();
    expect(dump(r)).not.toContain("ending twist");
    const tv = await getFriendsOnTitle(db as never, "me", 20, "tv", { hideRatings: true });
    expect(tv.entries[0]).toMatchObject({ status: "watching", rating: null });
  });

  it("the friends' activity feed: shelf moves only (no rating, review, season or episode event)", async () => {
    const open = await getActivity(db as never, "me");
    expect(open.items.some((i) => i.review || i.rating || i.scope !== "title")).toBe(true);
    const { items } = await getActivity(db as never, "me", 1, new Date(), { hideRatings: true });
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) {
      expect(i).toMatchObject({ kind: "shelf", scope: "title", rating: null, review: null });
    }
    expect(dump(items)).not.toContain("Best episode ever");
    expect(dump(items)).not.toContain("ending twist");
  });

  it("a friend's shelves (profile) carry no stars or review flags to a spoiler-free viewer; mine keep my own", async () => {
    const f = applyHideRatings(DEFAULT_FILTERS, HIDE);
    const theirs = await loadActivity(db as never, "me", "fr", f, { country: "US" });
    expect(theirs.length).toBe(3);
    for (const r of theirs) expect([r.rating, r.ratedAt, r.hasReview, r.tomatometer, r.popcornmeter, r.imdb]).toEqual([null, null, false, null, null, null]);
    const mine = await loadActivity(db as never, "me", "me", f, { country: "US" });
    expect(mine[0]).toMatchObject({ rating: 15, hasReview: true, tomatometer: null, imdb: null });
    // control: ratings visible → the friend's stars and the scores are there
    const open = await loadActivity(db as never, "me", "fr", DEFAULT_FILTERS, { country: "US" });
    expect(open.find((r) => r.tmdbId === 10)).toMatchObject({ rating: 19, tomatometer: 91 });
    // the hydrated cards (what is on screen) carry no score
    noScoreFields(await hydrateActivity(db as never, mine, f, "US"));
  });

  it("the home carousel: no score chip, no star in the friends line, only shelf moves count", async () => {
    const f = applyHideRatings(DEFAULT_FILTERS, HIDE);
    const popular = await loadSections(db as never, { scope: "home", country: "US", filters: f }, ["popular"], "me");
    const items = popular.flatMap((x) => x.items);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.score === null)).toBe(true);
    const picks = await getFriendsPicks(db as never, "me", "movie", new Date(), 40, { hideRatings: true });
    expect(picks.map((p) => p.line)).toEqual(["fr watched it"]);
    expect((await getFriendsPicks(db as never, "me", "movie"))[0].line).toContain("★");
  });

  it("notifications: a friend's review bell keeps the sentence but not the stars (bell and push read the same rows)", async () => {
    await db.insert(notifications).values({
      userId: "me", type: "friend_review", mediaType: "movie", tmdbId: 0, dedupeKey: today,
      payload: { entries: [{ userId: "fr", kind: "movie", tmdbId: 10, rating: 19, at: new Date().toISOString() }] },
    } as never);
    const [open] = await listNotifications(db as never, "fr");
    void open; // fr has the setting off: nothing addressed to them
    // me has it on:
    const mine = (await listNotifications(db as never, "me")).find((n) => n.type === "friend_review");
    expect(mine && mine.type === "friend_review" && mine.entries[0].rating).toBeNull();
    expect(mine && mine.type === "friend_review" && mine.entries[0].author.handle).toBe("h_fr");
    // the same row for somebody with the setting off carries the stars
    await db.update(userSettings).set({ hideRatings: false }).where(eq(userSettings.userId, "me"));
    const off = (await listNotifications(db as never, "me")).find((n) => n.type === "friend_review");
    expect(off && off.type === "friend_review" && off.entries[0].rating).toBe(19);
    await db.update(userSettings).set({ hideRatings: true }).where(eq(userSettings.userId, "me"));
  });
});

describe("Hide ratings: smart lists", () => {
  const edit = { genres: "27", lang: "en", released: "all" };
  const rowOf = async (id: string) => (await db.select().from(savedViews).where(eq(savedViews.id, id)))[0];

  it("saving an edit of a list while ratings are hidden keeps the list's score rules (minimums AND review-count minimums) and, when the edit names no sort, its score sort", async () => {
    const made = await createView(db as never, "me", { scope: "home", name: "Great ones", params: { rt: "80", pop: "70", imdb: "7", critics: "100", audience: "5000", votes: "20000", sort: "tomatometer", genres: "27" } });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    // the page the owner edited never showed the score rules: it sends the filters it had (no score keys, default sort)
    expect((await updateViewParams(db as never, "me", { id: made.view.id, params: edit })).ok).toBe(true);
    expect((await rowOf(made.view.id)).params).toMatchObject({ rt: "80", pop: "70", imdb: "7", critics: "100", audience: "5000", votes: "20000", sort: "tomatometer", genres: "27" });
    // the edit bar of a spoiler-free owner names the sort on screen: "newest" moves the list off the hidden score sort; the rules stay
    expect((await updateViewParams(db as never, "me", { id: made.view.id, params: { ...edit, sort: "newest" } })).ok).toBe(true);
    const moved = (await rowOf(made.view.id)).params;
    expect(moved.sort).toBeUndefined();
    expect(moved).toMatchObject({ rt: "80", critics: "100", votes: "20000" });
    // and any other visible sort is saved as picked
    await updateViewParams(db as never, "me", { id: made.view.id, params: { ...edit, sort: "reviews" } });
    expect((await rowOf(made.view.id)).params).toMatchObject({ sort: "reviews", rt: "80", critics: "100" });
    // somebody with the setting off really changes them
    await db.update(userSettings).set({ hideRatings: false }).where(eq(userSettings.userId, "me"));
    await updateViewParams(db as never, "me", { id: made.view.id, params: edit });
    expect((await rowOf(made.view.id)).params.rt).toBeUndefined();
    await db.update(userSettings).set({ hideRatings: true }).where(eq(userSettings.userId, "me"));
  });

  it("the filter bar gets the lists without their score rules but WITH their review-count minimums (they are applied, so the list reads as active where the page shows the same filters)", async () => {
    const { matchesView } = await import("./view-params");
    const { stripScoreParams } = await import("./hide-ratings");
    const params = { rt: "80", critics: "100", sort: "tomatometer", genres: "27", lang: "en", released: "all" };
    const page = { genres: "27", lang: "en", released: "all", critics: String(DEFAULT_THRESHOLDS.minCritics), audience: String(DEFAULT_THRESHOLDS.minAudience), votes: String(DEFAULT_THRESHOLDS.minVotes) };
    expect(matchesView(page, params, "home")).toBe(false);
    const kept = stripScoreParams(params, true, { keepMinimums: true });
    expect(kept).toEqual({ critics: "100", genres: "27", lang: "en", released: "all" });
    expect(matchesView(page, kept, "home")).toBe(false); // the list's critics minimum (100) is not this page's (the built-in 5)
    expect(matchesView({ ...page, critics: "100" }, kept, "home")).toBe(true);
    // the full strip (minimums too) is still what it was
    expect(stripScoreParams(params, true)).toEqual({ genres: "27", lang: "en", released: "all" });
  });

  it("a spoiler-free viewer gets the list's OWN review-count minimums: own page, shared view and counts agree (score rules and score sort still dropped)", async () => {
    const { stripScoreParams } = await import("./hide-ratings");
    const { viewStat } = await import("./smart-list-data");
    const { effectiveParams } = await import("./defaults");
    const { readSmartListUrl, resolveViewParams } = await import("./view-params");
    // Every seeded movie / show has 200 critic reviews, 9,000 audience ratings and 90,000 IMDb votes: the built-in 5 / 100 / 500 keep all of them, these hide all.
    const made = await createView(db as never, "me", { scope: "home", name: "Very reviewed", params: { rt: "90", pop: "80", critics: "1000", audience: "100000", votes: "1000000", sort: "tomatometer", lang: "en" } });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const defaults = { critics: String(DEFAULT_THRESHOLDS.minCritics), audience: String(DEFAULT_THRESHOLDS.minAudience), votes: String(DEFAULT_THRESHOLDS.minVotes) };
    const keep = (p: Record<string, string>) => stripScoreParams(p, true, { keepMinimums: true });

    // the owner's own page (v/[id]/page.tsx): the stripped view, shown as saved
    const stripped = { ...made.view, params: keep(made.view.params) };
    expect(stripped.params).toMatchObject({ critics: "1000", audience: "100000", votes: "1000000" });
    expect(stripped.params.rt).toBeUndefined();
    expect(stripped.params.sort).toBeUndefined();
    const own = applyHideRatings(parseFilters(effectiveParams(defaults, readSmartListUrl({}, stripped.params, defaults, "home").url), "home"), HIDE);
    expect(own).toMatchObject({ minCritics: 1000, minAudience: 100000, minVotes: 1000000, minRt: null, minPop: null, sort: "newest", hideRatings: true });

    // a shared view (v/[id]/shared.tsx): the same params, resolved the same way
    const shared = applyHideRatings(parseFilters(keep(resolveViewParams(made.view.params, [] as never)), "home"), HIDE);
    expect(shared).toMatchObject({ minCritics: 1000, minAudience: 100000, minVotes: 1000000, minRt: null, sort: "newest" });

    // the results and the counts (Library, pinned pills: viewStat on the stripped view) are the same set: hidden by the list's minimums
    const page = await queryMovies(db as never, own, { country: "US", limit: 100 });
    const sharedPage = await queryMovies(db as never, shared, { country: "US", limit: 100 });
    expect(page.items.map((m) => m.tmdbId)).toEqual([]);
    expect(sharedPage.items.map((m) => m.tmdbId)).toEqual([]);
    expect((await viewStat(db as never, "me", stripped, "", "US", true)).n).toBe(0);
    expect((await viewStat(db as never, "me", made.view, "", "US", true)).n).toBe(0); // the Library passes the stored view
    // and with the built-in minimums (what a stripped list used to fall back to) everything would have shown: the difference is the point
    expect((await queryMovies(db as never, applyHideRatings(parseFilters({ lang: "en" }, "home"), HIDE), { country: "US", limit: 100 })).items.length).toBeGreaterThan(0);

    // a list whose minimums let titles through: page, shared view and counts all show the same ones
    const open = await createView(db as never, "me", { scope: "home", name: "Fairly reviewed", params: { rt: "90", critics: "150", audience: "100", votes: "100", lang: "en" } });
    if (!open.ok) throw new Error("create failed");
    const ofView = { ...open.view, params: keep(open.view.params) };
    const f = applyHideRatings(parseFilters(effectiveParams(defaults, readSmartListUrl({}, ofView.params, defaults, "home").url), "home"), HIDE);
    const shown = (await queryMovies(db as never, f, { country: "US", limit: 100 })).items.length;
    expect(shown).toBeGreaterThan(0);
    expect((await viewStat(db as never, "me", ofView, "", "US", true)).n).toBe(shown);
    expect((await viewStat(db as never, "me", open.view, "", "US", true)).n).toBe(shown);
  });

  it("every place that strips a list's params for a spoiler-free viewer keeps the review-count minimums (static scan)", () => {
    for (const f of ["src/app/v/[id]/shared.tsx", "src/app/v/[id]/page.tsx", "src/lib/smart-list-page.ts", "src/lib/defaults.ts"]) {
      const src = readFileSync(f, "utf8");
      const calls = [...src.matchAll(/stripScoreParams\(/g)];
      expect(calls.length, f).toBeGreaterThan(0);
      for (const m of calls) {
        let depth = 0;
        let end = m.index! + m[0].length - 1;
        for (; end < src.length; end++) {
          if (src[end] === "(") depth++;
          else if (src[end] === ")" && --depth === 0) break;
        }
        expect(src.slice(m.index!, end), f).toContain("keepMinimums: true");
      }
    }
  });
});

describe("Hide ratings: \"Most reviewed\" stays (it is a count, not a score)", () => {
  it("a spoiler-free user can sort by it on every browse page, and the query orders by the review count", async () => {
    const { sortsFor } = await import("./movie-filters");
    const { showSortsFor } = await import("./show-filters");
    for (const keys of [sortsFor("home", "now", true), sortsFor("theaters", "now", true), showSortsFor("now", true)]) expect(keys.map((k) => k.key)).toContain("reviews");
    expect(parseFilters({ sort: "reviews" }, "home").sort).toBe("reviews");
    expect(applyHideRatings(parseFilters({ sort: "reviews" }), HIDE).sort).toBe("reviews");
    expect(applyHideRatings(parseShowFilters({ sort: "reviews" }), HIDE).sort).toBe("reviews");
    const page = await queryMovies(db as never, applyHideRatings(parseFilters({ sort: "reviews" }), HIDE), { country: "US" });
    expect(page.items.length).toBeGreaterThan(0);
    noScoreFields(page);
  });
});

describe("Hide ratings: every page hands the setting to its TitlesProvider", () => {
  // The Seasons section prints the "Reviews hidden" line from its provider's flag, so no page may forget it.
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [join(dir, f)] : []));
  it("each <TitlesProvider …> in the app passes hideRatings", () => {
    const missing: string[] = [];
    for (const f of [...files("src/app"), ...files("src/components")]) {
      for (const m of readFileSync(f, "utf8").matchAll(/<TitlesProvider\b[^>]*>/g)) if (!/hideRatings/.test(m[0])) missing.push(`${f}: ${m[0]}`);
    }
    expect(missing).toEqual([]);
  });
});

describe("Hide ratings: the data layer's flag is opt-in, so every call site must pass it (static scan of src/app and src/components)", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [join(dir, f)] : []));
  /** The text between the parentheses of the call that starts at `open` (balanced; strings and comments are not special-cased: good enough for our call sites). */
  const argsAt = (src: string, open: number) => {
    let depth = 0;
    for (let i = open; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) return src.slice(open + 1, i);
    }
    return src.slice(open + 1);
  };
  /** Calls that read the setting through their own arguments. */
  const WITH_OPTION = ["getFriendsOnTitle", "getActivity", "getShowProgress", "getSeasonEpisodes", "getSeasonUI", "getTrackingData", "getFriendsPicks", "loadSmartLists", "viewPreviews", "viewStats", "toCards", "loadShelves"];
  /** Parsers: their result must go straight through `applyHideRatings` (the page's one rule for score sorts and minimums). */
  const PARSERS = ["parseFilters", "parseShowFilters"];
  /** Calls that only need the thresholds or the services (no card, no score ever leaves them): reviewed, not spelled out. */
  const NOT_SCORES = new Set(["src/app/settings/browsing/page.tsx", "src/app/settings/page.tsx", "src/app/api/search/route.ts"]);

  const all = [...files("src/app"), ...files("src/components")];
  it("scans something (the guard itself is not vacuous)", () => {
    expect(all.length).toBeGreaterThan(50);
    expect(all.some((f) => /src\/app\/page\.tsx$/.test(f))).toBe(true);
  });

  it("every option-taking call names hideRatings (or hide) in its arguments", () => {
    const bad: string[] = [];
    for (const f of all) {
      const src = readFileSync(f, "utf8");
      for (const fn of WITH_OPTION) {
        for (const m of src.matchAll(new RegExp(`(?<![\\w.])${fn}\\(`, "g"))) {
          // the definition itself and imports are not calls
          if (/(function|import|\{)\s*$/.test(src.slice(Math.max(0, m.index! - 20), m.index!))) continue;
          if (!/\bhide(Ratings)?\b/.test(argsAt(src, m.index! + m[0].length - 1))) bad.push(`${f}: ${fn}(…)`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("every parseFilters / parseShowFilters result goes through applyHideRatings", () => {
    const bad: string[] = [];
    for (const f of all) {
      if (NOT_SCORES.has(f.replaceAll("\\", "/"))) continue;
      const src = readFileSync(f, "utf8");
      for (const fn of PARSERS) {
        for (const m of src.matchAll(new RegExp(`(?<![\\w.])${fn}\\(`, "g"))) {
          if (/(function|import|\{)\s*$/.test(src.slice(Math.max(0, m.index! - 20), m.index!))) continue;
          if (!/applyHideRatings\(\s*$/.test(src.slice(Math.max(0, m.index! - 30), m.index!))) bad.push(`${f}: ${fn}(…)`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
