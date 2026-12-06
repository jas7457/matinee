import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { addDays, todayUS } from "./format";
import { todayIn } from "./countries";
import { applyHideRatings, DEFAULT_FILTERS, DEFAULT_THRESHOLDS, type MovieFilters } from "./movie-filters";
import { DEFAULT_SHOW_FILTERS, type ShowFilters } from "./show-filters";
import { countMovies, getFilterOptions, getMoviesByIds, getSimilarMovies, queryMovies } from "./movies-query";
import { countShows, getShowFilterOptions, getShowsByIds, getSimilarShows, queryShows } from "./shows-query";
import { hasTrustedScoreCond } from "./reviewed-sql";

/**
 * The review-count rule ("Hide titles with fewer reviews than", Settings → Browsing): on browse pages a title stays when ANY of its scores has
 * enough reviews (critics ≥ minCritics with a Tomatometer, audience ≥ minAudience with a Popcornmeter, votes ≥ minVotes with an IMDb rating);
 * "Any" (0) keeps every title that has that score at all; all three at "Any" hides nothing.
 */
const db = drizzle("memory://", { schema: s });
const today = todayUS();
const day = (n: number) => addDays(today, n);
const OWNER = { minCritics: 5, minAudience: 100, minVotes: 500 };
const mf = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], ...OWNER, ...o });
const sf = (o: Partial<ShowFilters> = {}): ShowFilters => ({ ...DEFAULT_SHOW_FILTERS, languages: [], ...OWNER, ...o });
const mids = async (o: Partial<MovieFilters> = {}, scope: "home" | "theaters" = "home") => (await queryMovies(db, mf(o), { country: "US", scope, limit: 100 })).items.map((m) => m.tmdbId).sort((a, b) => a - b);
const sids = async (o: Partial<ShowFilters> = {}) => (await queryShows(db, sf(o), "now", 1, { country: "US", limit: 100 })).items.map((m) => m.tmdbId).sort((a, b) => a - b);

type Rt = { rtCritic?: number; rtCriticCount?: number; rtAudience?: number; rtAudienceCount?: number; imdbRating?: number; imdbVotes?: number };
/** 1: only the critics are enough · 2: only the audience · 3: only IMDb · 4: every score thin · 5: no ratings row · 6: a critic score with no count · 7: only a thin audience score. */
const RATINGS: Record<number, Rt | null> = {
  1: { rtCritic: 80, rtCriticCount: 10, rtAudience: 70, rtAudienceCount: 20, imdbRating: 6.1, imdbVotes: 50 },
  2: { rtCritic: 60, rtCriticCount: 2, rtAudience: 75, rtAudienceCount: 150, imdbRating: 5.5, imdbVotes: 40 },
  3: { rtCritic: 50, rtCriticCount: 1, rtAudience: 65, rtAudienceCount: 30, imdbRating: 7.2, imdbVotes: 800 },
  4: { rtCritic: 90, rtCriticCount: 2, rtAudience: 80, rtAudienceCount: 20, imdbRating: 7.7, imdbVotes: 50 },
  5: null,
  6: { rtCritic: 70 },
  7: { rtAudience: 90, rtAudienceCount: 5 },
};

async function movie(id: number, o: Partial<typeof s.movies.$inferInsert> = {}) {
  await db.insert(s.movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, originalLanguage: "en", tmdbPopularity: 1, homeReleaseDate: "2026-03-01", firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, ...o });
  await db.insert(s.movieGenres).values({ movieId: id, genreId: 1 });
  await db.insert(s.availability).values({ movieId: id, providerId: 1, type: "flatrate" });
}
async function show(id: number) {
  await db.insert(s.shows).values({
    tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, originalLanguage: "en", tmdbPopularity: 1, isListed: true, isAvailable: true, status: "Returning Series",
    firstAirDate: "2020-01-01", numberOfSeasons: 1, latestSeasonNumber: 1, latestSeasonAirDate: day(-30),
  });
  await db.insert(s.showGenres).values({ showId: id, genreId: 18 });
  await db.insert(s.showAvailability).values({ showId: id, providerId: 1, type: "flatrate" });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values({ id: 1, name: "Horror" });
  await db.insert(s.tvGenres).values({ id: 18, name: "Drama" }).onConflictDoNothing();
  await db.insert(s.services).values({ key: "netflix", name: "Netflix", isFeatured: true });
  await db.insert(s.providers).values({ id: 1, name: "Netflix", serviceKey: "netflix" });
  for (const [k, r] of Object.entries(RATINGS)) {
    const id = Number(k);
    await movie(id);
    await show(id);
    if (r) {
      await db.insert(s.ratings).values({ movieId: id, ...r });
      await db.insert(s.showRatings).values({ showId: id, ...r });
    }
  }
});

describe("hasTrustedScoreCond", () => {
  it("is no condition at all when every minimum is Any", () => {
    const cols = { critic: s.ratings.rtCritic, criticCount: s.ratings.rtCriticCount, audience: s.ratings.rtAudience, audienceCount: s.ratings.rtAudienceCount, imdb: s.ratings.imdbRating, imdbVotes: s.ratings.imdbVotes };
    expect(hasTrustedScoreCond(cols, { minCritics: 0, minAudience: 0, minVotes: 0 })).toBeUndefined();
    expect(hasTrustedScoreCond(cols, { minCritics: 0, minAudience: 0, minVotes: 1 })).toBeDefined();
  });
  it("built-in defaults are non-zero, so the rule applies to everybody who never changed them", () => {
    expect(DEFAULT_THRESHOLDS.minCritics + DEFAULT_THRESHOLDS.minAudience + DEFAULT_THRESHOLDS.minVotes).toBeGreaterThan(0);
  });
});

describe("browse pages hide a title when no score has enough reviews (movies)", () => {
  it("keeps a title when ANY one source is enough: critics alone, audience alone, IMDb alone", async () => {
    // 1 critics (10 ≥ 5), 2 audience (150 ≥ 100), 3 IMDb (800 ≥ 500); 4 all thin, 5 no ratings, 6 no count, 7 thin audience: hidden.
    expect(await mids()).toEqual([1, 2, 3]);
    expect(await mids({ minCritics: 5, minAudience: 100_000, minVotes: 100_000 })).toEqual([1]);
    expect(await mids({ minCritics: 100_000, minAudience: 100, minVotes: 100_000 })).toEqual([2]);
    expect(await mids({ minCritics: 100_000, minAudience: 100_000, minVotes: 500 })).toEqual([3]);
  });
  it("a score exactly at its minimum counts", async () => {
    expect(await mids({ minCritics: 10, minAudience: 100_000, minVotes: 100_000 })).toEqual([1]);
    expect(await mids({ minCritics: 11, minAudience: 100_000, minVotes: 100_000 })).toEqual([]);
  });
  it("Any for a source keeps every title that has that score at all (and none without it)", async () => {
    expect(await mids({ minCritics: 0, minAudience: 100_000, minVotes: 100_000 })).toEqual([1, 2, 3, 4, 6]); // a Tomatometer, however thin
    expect(await mids({ minCritics: 100_000, minAudience: 0, minVotes: 100_000 })).toEqual([1, 2, 3, 4, 7]); // a Popcornmeter
    expect(await mids({ minCritics: 100_000, minAudience: 100_000, minVotes: 0 })).toEqual([1, 2, 3, 4]); // an IMDb rating
    expect(await mids({ minCritics: 0, minAudience: 0, minVotes: 100_000 })).toEqual([1, 2, 3, 4, 6, 7]);
  });
  it("all three on Any hides nothing (a title with no scores at all stays)", async () => {
    expect(await mids({ minCritics: 0, minAudience: 0, minVotes: 0 })).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("the built-in defaults are 5 / 100 / 500 and hide what the rule hides (1 has 10 critics, 2 has 150 ratings, 3 has 800 votes)", async () => {
    expect(DEFAULT_THRESHOLDS).toEqual({ minCritics: 5, minAudience: 100, minVotes: 500 });
    expect(await mids({ ...DEFAULT_THRESHOLDS })).toEqual([1, 2, 3]);
    expect(await mids({ ...DEFAULT_THRESHOLDS })).toEqual(await mids());
  });
  it("the earlier, stricter built-ins (20 / 500 / 1,000) would hide all three: stored values of that kind still work", async () => {
    expect(await mids({ minCritics: 20, minAudience: 500, minVotes: 1000 })).toEqual([]);
  });
  it("Hide ratings users get the same rule with their stored minimums (it is about popularity, not spoilers)", async () => {
    const f = applyHideRatings(mf(), true);
    expect(f.hideRatings).toBe(true);
    expect((await queryMovies(db, f, { country: "US", limit: 100 })).items.map((m) => m.tmdbId).sort()).toEqual([1, 2, 3]);
  });
  it("score filters and sorts still skip thin scores on top of the rule", async () => {
    // 1's 80% Tomatometer has 10 critics (counts); 2's 60% has 2 (doesn't, though the title stays for its audience).
    expect(await mids({ minRt: 55 })).toEqual([1]);
  });
});

describe("the counts agree with the list", () => {
  it("countMovies, service counts, genre counts and language counts follow the hidden set", async () => {
    for (const m of [OWNER, { minCritics: 0, minAudience: 100_000, minVotes: 100_000 }, { minCritics: 0, minAudience: 0, minVotes: 0 }]) {
      const n = (await mids(m)).length;
      expect(await countMovies(db, mf(m), "US")).toBe(n);
      const o = await getFilterOptions(db, "US", mf(m));
      expect(o.services.find((x) => x.key === "netflix")!.matchCount).toBe(n);
      expect(o.genres.find((g) => g.id === 1)!.movieCount).toBe(n);
      expect(o.languages.find((l) => l.code === "en")!.count).toBe(n);
    }
  });
  it("TV: the same", async () => {
    for (const m of [OWNER, { minCritics: 0, minAudience: 100_000, minVotes: 100_000 }, { minCritics: 0, minAudience: 0, minVotes: 0 }]) {
      const n = (await sids(m)).length;
      expect(await countShows(db, sf(m), "US")).toBe(n);
      const o = await getShowFilterOptions(db, "US", sf(m));
      expect(o.services.find((x) => x.key === "netflix")!.matchCount).toBe(n);
      expect(o.genres.find((g) => g.id === 18)!.showCount).toBe(n);
      expect(o.languages.find((l) => l.code === "en")!.count).toBe(n);
    }
  });
});

describe("TV Now: the same rule", () => {
  it("any one source keeps a show; thin / missing scores hide it; Any semantics; all Any hides nothing", async () => {
    expect(await sids()).toEqual([1, 2, 3]);
    expect(await sids({ minCritics: 0, minAudience: 100_000, minVotes: 100_000 })).toEqual([1, 2, 3, 4, 6]);
    expect(await sids({ minCritics: 0, minAudience: 0, minVotes: 0 })).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe("explicit lookups and other pages show everything", () => {
  it("getMoviesByIds / getShowsByIds (library, lists, profiles, search, series row) are not filtered, and thin scores are still dimmed", async () => {
    const m = await getMoviesByIds(db, [4, 5, 1], mf(), { country: "US" });
    expect(m.map((x) => x.tmdbId)).toEqual([4, 5, 1]);
    expect(m[0].tomatometer).toEqual({ value: 90, count: 2, faded: true });
    expect((await getShowsByIds(db, [4, 5], sf(), { country: "US" })).map((x) => x.tmdbId)).toEqual([4, 5]);
  });
  it("`ids` (the home carousel) goes through the rule like the page", async () => {
    const r = await queryMovies(db, mf(), { country: "US", ids: [1, 4, 5], limit: 100 });
    expect(r.items.map((m) => m.tmdbId)).toEqual([1]);
  });
  it("More like this leaves out hidden titles", async () => {
    const me = { tmdbId: 1, originalLanguage: "en", genreIds: [1] };
    const out = await getSimilarMovies(db, me, { recommended: [4, 5, 2], similar: [] }, mf(), "US", 10);
    expect(out.map((x) => x.tmdbId).sort()).toEqual([2, 3]);
    const all = await getSimilarMovies(db, me, { recommended: [4, 5, 2], similar: [] }, mf({ minCritics: 0, minAudience: 0, minVotes: 0 }), "US", 10);
    expect(all.map((x) => x.tmdbId).sort()).toEqual([2, 3, 4, 5, 6, 7]);
    const tv = await getSimilarShows(db, 1, sf(), "US", 10);
    expect(tv.map((x) => x.tmdbId).sort()).toEqual([2, 3]);
  });
});

describe("Coming soon is not affected", () => {
  it("a title with no reviews yet still shows on Coming soon, whatever the minimums", async () => {
    await movie(40, { isListed: false, isAvailable: false, upcomingTheatricalDate: day(5), upcomingHomeDate: day(7) });
    await db.insert(s.shows).values({ tmdbId: 40, name: "Soon show", sortName: "soon show", originalLanguage: "en", isListed: true, isAvailable: false, status: "Planned", nextSeasonNumber: 1, nextSeasonAirDate: day(10) });
    for (const scope of ["home", "theaters"] as const) {
      expect((await queryMovies(db, mf({ when: "soon" }), { country: "US", scope, limit: 100 })).items.map((m) => m.tmdbId)).toContain(40);
    }
    expect((await queryShows(db, sf(), "soon", 1, { country: "US", limit: 100 })).items.map((m) => m.tmdbId)).toContain(40);
    expect(await countMovies(db, mf({ when: "soon" }), "US", "home")).toBeGreaterThanOrEqual(1);
  });
});

describe("In theaters: a film from the last 14 days is exempt", () => {
  it("shows a fresh film with few reviews, hides an older one, and keeps well-reviewed ones", async () => {
    // 50: opened 3 days ago, no ratings; 51: opened 14 days ago (still exempt), no ratings; 52: opened 15 days ago, no ratings; 53: 15 days ago, well reviewed.
    await movie(50, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-3) });
    await movie(51, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-14) });
    await movie(52, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-15) });
    await movie(53, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-15) });
    await db.insert(s.ratings).values({ movieId: 53, imdbRating: 7, imdbVotes: 9000 });
    expect(await mids({}, "theaters")).toEqual([50, 51, 53]);
    expect(await countMovies(db, mf(), "US", "theaters")).toBe(3);
    const o = await getFilterOptions(db, "US", mf(), "theaters");
    expect(o.genres.find((g) => g.id === 1)!.movieCount).toBe(3);
    // All Any: nothing is hidden, the exemption has nothing to do.
    expect(await mids({ minCritics: 0, minAudience: 0, minVotes: 0 }, "theaters")).toEqual([50, 51, 52, 53]);
  });
  it("the exemption is for In theaters only: At home hides the same fresh film", async () => {
    await db.update(s.movies).set({ isListed: true, isAvailable: true }).where((await import("drizzle-orm")).eq(s.movies.tmdbId, 50));
    expect(await mids({}, "home")).not.toContain(50);
    await db.update(s.movies).set({ isListed: false, isAvailable: false }).where((await import("drizzle-orm")).eq(s.movies.tmdbId, 50));
  });
});

describe("In theaters exemption: dates, countries and counts", () => {
  const caToday = todayIn("CA");
  const cday = (n: number) => addDays(caToday, n);
  const caRow = (id: number, o: Partial<typeof s.titleCountry.$inferInsert>) =>
    db.insert(s.titleCountry).values({ mediaType: "movie", tmdbId: id, country: "CA", isAvailable: false, isListed: false, inTheaters: true, ...o });
  const theaters = async (country: "US" | "CA", o: Partial<MovieFilters> = {}) => (await queryMovies(db, mf(o), { country, scope: "theaters", limit: 100 })).items.map((m) => m.tmdbId).sort((a, b) => a - b);

  it("a film with no theatrical date counts from the day it was first seen in theaters (inTheatersSince)", async () => {
    // 60: no date, first seen 3 days ago; 61: no date, first seen 20 days ago; both without ratings
    await movie(60, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: null, inTheatersSince: day(-3) });
    await movie(61, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: null, inTheatersSince: day(-20) });
    const ids = await theaters("US");
    expect(ids).toContain(60);
    expect(ids).not.toContain(61);
    // the theatrical date wins when there is one (62: opened 30 days ago, first seen 2 days ago: not exempt)
    await movie(62, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-30), inTheatersSince: day(-2) });
    expect(await theaters("US")).not.toContain(62);
  });

  it("the exemption follows the country's own theatrical date (Canada)", async () => {
    // 63: opened 30 days ago in the US but 3 days ago in Canada; 64: the other way round; no ratings
    await movie(63, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-30), inTheatersSince: day(-30) });
    await caRow(63, { theatricalDate: cday(-3), inTheatersSince: cday(-3) });
    await movie(64, { isListed: false, isAvailable: false, inTheaters: true, usTheatricalDate: day(-2), inTheatersSince: day(-2) });
    await caRow(64, { theatricalDate: cday(-40), inTheatersSince: cday(-40) });
    const us = await theaters("US");
    const ca = await theaters("CA");
    expect(us).toContain(64);
    expect(us).not.toContain(63);
    expect(ca).toContain(63);
    expect(ca).not.toContain(64);
    // the counts of each country follow its own list
    expect(await countMovies(db, mf(), "US", "theaters")).toBe(us.length);
    expect(await countMovies(db, mf(), "CA", "theaters")).toBe(ca.length);
  });

  it("genre and language option counts follow the list with the exemption (both countries)", async () => {
    for (const country of ["US", "CA"] as const) {
      const n = (await theaters(country)).length;
      expect(n).toBeGreaterThan(0);
      const o = await getFilterOptions(db, country, mf(), "theaters");
      expect(o.genres.find((g) => g.id === 1)!.movieCount, country).toBe(n);
      expect(o.languages.find((l) => l.code === "en")!.count, country).toBe(n);
    }
  });
});

describe("TV Now: a season that premiered in the last 14 days is exempt", () => {
  // 70: season premiered 14 days ago, no ratings (kept); 71: 15 days ago, no ratings (hidden); 72: 15 days ago, well reviewed (kept);
  // 73: premiered 3 days ago with only thin scores (kept); 75: no season date at all (no exemption, hidden)
  const newShow = async (id: number, seasonDay: number | null, r?: Rt) => {
    await show(id);
    await db.update(s.shows).set({ latestSeasonAirDate: seasonDay === null ? null : day(seasonDay) }).where(eq(s.shows.tmdbId, id));
    if (r) await db.insert(s.showRatings).values({ showId: id, ...r });
  };
  beforeAll(async () => {
    await newShow(70, -14);
    await newShow(71, -15);
    await newShow(72, -15, { imdbRating: 7, imdbVotes: 9000 });
    await newShow(73, -3, RATINGS[4]!);
    await newShow(75, null); // no season date at all: no exemption
  });
  const ours = (ids: number[]) => ids.filter((i) => i >= 70);

  it("keeps a show whose season premiered 14 days ago, hides 15 days ago, keeps the well-reviewed one and the thin-scored fresh one", async () => {
    expect(ours(await sids())).toEqual([70, 72, 73]);
  });
  it("all three minimums on Any hide nothing, so the grace has nothing to do", async () => {
    expect(ours(await sids({ minCritics: 0, minAudience: 0, minVotes: 0 }))).toEqual([70, 71, 72, 73, 75]);
  });
  it("the counts agree: countShows, the service, genre and language option counts", async () => {
    const n = (await sids()).length;
    expect(await countShows(db, sf(), "US")).toBe(n);
    const o = await getShowFilterOptions(db, "US", sf());
    expect(o.services.find((x) => x.key === "netflix")!.matchCount).toBe(n);
    expect(o.genres.find((g) => g.id === 18)!.showCount).toBe(n);
    expect(o.languages.find((l) => l.code === "en")!.count).toBe(n);
  });
  it("a show without a season date and Similar shows get no grace", async () => {
    expect(await sids()).not.toContain(75);
    const tv = await getSimilarShows(db, 1, sf(), "US", 20);
    expect(tv.map((x) => x.tmdbId)).not.toContain(70);
  });
  it("Coming soon is unaffected: it ignores the rule and the grace", async () => {
    const before = (await queryShows(db, sf(), "soon", 1, { country: "US", limit: 100 })).items.map((m) => m.tmdbId);
    expect(before.some((i) => i >= 70 && i < 80)).toBe(false); // these shows are on Now, not upcoming
    expect(await countShows(db, sf(), "US", "soon")).toBe(before.length);
  });
});
