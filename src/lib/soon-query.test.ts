import { beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { countMovies, getFilterOptions, getMovieDetail, queryMovies } from "./movies-query";
import { todayUS } from "./format";

const db = drizzle("memory://", { schema: s });
const today = todayUS();
const day = (n: number) => new Date(Date.parse(today + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const f = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], when: "soon", ...o });
const theaters = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { country: "US", scope: "theaters", limit: 100 })).items;
const home = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { country: "US", scope: "home", limit: 100 })).items;
const ids = (items: { tmdbId: number }[]) => items.map((m) => m.tmdbId);

async function movie(id: number, o: Partial<typeof s.movies.$inferInsert> & { genres?: number[] }) {
  const { genres: gs, ...rest } = o;
  await db.insert(s.movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, originalLanguage: "en", tmdbPopularity: 1, ...rest });
  for (const g of gs ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }, { id: 2, name: "Comedy" }]);
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix", sortOrder: 1 }, { key: "hulu", name: "Hulu", sortOrder: 2 }, { key: "tubi", name: "Tubi", sortOrder: 3 }]);
  // Theatrical: 1 soon & obscure, 2 soon & hyped (horror), 3 later (French comedy), 4 date long past (not upcoming), 5 already in theaters now, 6 none
  await movie(1, { upcomingTheatricalDate: day(3), tmdbPopularity: 5, genres: [2] });
  await movie(2, { upcomingTheatricalDate: day(10), tmdbPopularity: 300, genres: [1], trailerKey: "abcdefghijk" });
  await movie(3, { upcomingTheatricalDate: day(40), tmdbPopularity: 50, originalLanguage: "fr", genres: [2] });
  await movie(4, { upcomingTheatricalDate: day(-10), tmdbPopularity: 99 }); // its date is long past (outside the grace period)
  await movie(5, { inTheaters: true, usTheatricalDate: day(-4), isListed: true, isAvailable: true });
  await movie(6, { tmdbPopularity: 70 });
  // Same day as 1, more popular
  await movie(7, { upcomingTheatricalDate: day(3), tmdbPopularity: 9 });
  // Home: 11 Netflix premiere, 12 plain digital, 13 Hulu premiere, 14 date long past (not upcoming)
  await movie(11, { upcomingHomeDate: day(7), upcomingHomeService: "netflix", tmdbPopularity: 10 });
  await movie(12, { upcomingHomeDate: day(2), tmdbPopularity: 60, genres: [1] });
  await movie(13, { upcomingHomeDate: day(15), upcomingHomeService: "hulu", tmdbPopularity: 8, originalLanguage: "ko" });
  await movie(14, { upcomingHomeDate: day(-10), tmdbPopularity: 80 });
  // Early scores (festival / press screenings). Movie 2 (opens day 10): RT 92 (150 critics), Popcorn 88 (800), IMDb 7.9 (3,000 votes).
  // Movie 1 (day 3): RT 60 (50 critics). Movie 3 (day 40): RT 97 on only 4 critics (too few to trust), IMDb 8.4 (2,500 votes).
  await db.insert(s.ratings).values([
    { movieId: 2, rtCritic: 92, rtCriticCount: 150, rtAudience: 88, rtAudienceCount: 800, imdbRating: 7.9, imdbVotes: 3000 },
    { movieId: 1, rtCritic: 60, rtCriticCount: 50 },
    { movieId: 3, rtCritic: 97, rtCriticCount: 4, imdbRating: 8.4, imdbVotes: 2500 },
    // Home: 11 (Netflix) RT 85 (60), 12 (plain digital) RT 70 (30) + IMDb 6.5 (9,000), 13 (Hulu) none
    { movieId: 11, rtCritic: 85, rtCriticCount: 60, rtAudience: 91, rtAudienceCount: 700 },
    { movieId: 12, rtCritic: 70, rtCriticCount: 30, imdbRating: 6.5, imdbVotes: 9000 },
  ]);
  // Two more home premieres: 15 free service (Tubi), 16 Netflix too (for the Subscription / Free split)
  await movie(15, { upcomingHomeDate: day(20), upcomingHomeService: "tubi", tmdbPopularity: 4 });
  await movie(16, { upcomingHomeDate: day(25), upcomingHomeService: "netflix", tmdbPopularity: 2, title: "Alpha", sortTitle: "alpha" });
});

describe("In Theaters → Coming soon", () => {
  it("lists movies opening after today, soonest first (same day: most popular first); today's opening and others are out", async () => {
    expect(ids(await theaters())).toEqual([7, 1, 2, 3]);
  });
  it("Most anticipated = TMDB popularity", async () => {
    expect(ids(await theaters({ sort: "popular" }))).toEqual([2, 3, 7, 1]);
  });
  it("filters by genre and language; services and how-you-watch don't exist on Theaters", async () => {
    expect(ids(await theaters({ genres: [2] }))).toEqual([1, 3]);
    expect(ids(await theaters({ languages: ["fr"] }))).toEqual([3]);
    expect(ids(await theaters({ services: ["netflix"], types: ["rent"] }))).toEqual([7, 1, 2, 3]);
    expect(await countMovies(db, f({ languages: ["en"] }), "US", "theaters")).toBe(3);
  });
  it("score filters apply like on Now: minimum scores, and scores below the review-count minimum don't count", async () => {
    const t = { minCritics: 20, minAudience: 500, minVotes: 1000 };
    expect(ids(await theaters({ minRt: 90, ...t }))).toEqual([2]); // movie 3's 97 has only 4 critics
    expect(ids(await theaters({ minRt: 90, ...t, minCritics: 0 }))).toEqual([2, 3]);
    expect(ids(await theaters({ minRt: 50, ...t }))).toEqual([1, 2]);
    expect(ids(await theaters({ minPop: 80, ...t }))).toEqual([2]);
    expect(ids(await theaters({ minImdb: 7.5, ...t }))).toEqual([2, 3]);
    expect(ids(await theaters({ minRt: 50, minImdb: 7.5, ...t }))).toEqual([2]); // all must pass
    expect(ids(await theaters({ minRt: 99, ...t }))).toEqual([]); // a movie with no score never passes a minimum
    expect(await countMovies(db, f({ minRt: 50, ...t }), "US", "theaters")).toBe(2);
  });
  it("score sorts: best first, movies with no score last, ties soonest first", async () => {
    expect(ids(await theaters({ sort: "tomatometer" }))).toEqual([2, 1, 7, 3]); // 92, 60, then no (trusted) score: soonest first
    expect(ids(await theaters({ sort: "tomatometer", minCritics: 0 }))).toEqual([3, 2, 1, 7]);
    expect(ids(await theaters({ sort: "popcornmeter" }))).toEqual([2, 7, 1, 3]); // only movie 2 has one; the rest by soonest
    expect(ids(await theaters({ sort: "imdb" }))).toEqual([3, 2, 7, 1]); // 8.4 (2,500 votes), 7.9, none
    expect(ids(await theaters({ sort: "title" }))).toEqual([1, 2, 3, 7]);
  });
  it("early scores come with the cards", async () => {
    const m = (await theaters()).find((x) => x.tmdbId === 2)!;
    expect(m.tomatometer).toMatchObject({ value: 92, count: 150 });
    expect(m.imdb.value).toBe(7.9);
    expect((await theaters()).find((x) => x.tmdbId === 7)!.tomatometer.value).toBeNull();
  });
  it("cards carry the date chip, the week and no service", async () => {
    const items = await theaters();
    expect(items.find((m) => m.tmdbId === 1)!.soon).toMatchObject({ kind: "theaters", date: day(3), service: null });
    expect(items.every((m) => m.soon && m.soon.chip)).toBe(true);
    expect(items.find((m) => m.tmdbId === 2)!.trailerKey).toBe("abcdefghijk");
  });
  it("the Now view is untouched (in-theater movies only)", async () => {
    const now = await queryMovies(db, { ...f(), when: "now" }, { country: "US", scope: "theaters", limit: 100 });
    expect(ids(now.items)).toEqual([5]);
    expect(now.items[0].soon).toBeUndefined();
  });
  it("filter options come from upcoming movies", async () => {
    const o = await getFilterOptions(db, "US", f(), "theaters");
    expect(o.genres.map((g) => [g.name, g.movieCount])).toEqual([["Comedy", 2], ["Horror", 1]]);
    expect(o.languages.map((l) => l.code).sort()).toEqual(["en", "fr"]);
  });
});

describe("At Home → Coming soon", () => {
  it("lists movies with an announced home date after today, soonest first", async () => {
    expect(ids(await home())).toEqual([12, 11, 13, 15, 16]);
  });
  it("shows the service when TMDB names one, plain digital otherwise", async () => {
    const items = await home();
    expect(items.find((m) => m.tmdbId === 11)!.soon).toMatchObject({ kind: "home", date: day(7), service: { key: "netflix", name: "Netflix" } });
    expect(items.find((m) => m.tmdbId === 12)!.soon!.service).toBeNull();
  });
  it("services filter: a known service must match; a movie with no known service shows for everyone", async () => {
    expect(ids(await home({ services: ["netflix"] }))).toEqual([12, 11, 16]);
    expect(ids(await home({ services: ["hulu"] }))).toEqual([12, 13]);
    expect(ids(await home({ services: ["netflix", "hulu"] }))).toEqual([12, 11, 13, 16]);
    expect(ids(await home({ services: ["disney-plus"] }))).toEqual([12]);
  });
  it("How you watch = the kind of arrival: Subscription (premiere on a service), Free (a free service), Rent / Buy (digital release)", async () => {
    expect(ids(await home({ types: ["subscription"] }))).toEqual([11, 13, 16]);
    expect(ids(await home({ types: ["free"] }))).toEqual([15]);
    expect(ids(await home({ types: ["rent"] }))).toEqual([12]);
    expect(ids(await home({ types: ["buy"] }))).toEqual([12]);
    expect(ids(await home({ types: ["rent", "buy"] }))).toEqual([12]);
    expect(ids(await home({ types: ["subscription", "free"] }))).toEqual([11, 13, 15, 16]);
    expect(ids(await home({ types: ["free", "rent"] }))).toEqual([12, 15]);
    expect(await countMovies(db, f({ types: ["subscription"] }), "US", "home")).toBe(3);
  });
  it("types combine with services and scores", async () => {
    expect(ids(await home({ types: ["subscription"], services: ["netflix"] }))).toEqual([11, 16]);
    expect(ids(await home({ types: ["rent"], services: ["netflix"] }))).toEqual([12]);
    expect(ids(await home({ types: ["subscription"], minRt: 80 }))).toEqual([11]);
    expect(ids(await home({ types: ["rent"], minRt: 80 }))).toEqual([]); // movie 12's RT is 70
  });
  it("score filters and sorts", async () => {
    expect(ids(await home({ minRt: 80 }))).toEqual([11]);
    expect(ids(await home({ minRt: 60 }))).toEqual([12, 11]);
    expect(ids(await home({ minPop: 90 }))).toEqual([11]);
    expect(ids(await home({ minImdb: 6 }))).toEqual([12]);
    expect(ids(await home({ minRt: 60, services: ["hulu"] }))).toEqual([12]);
    expect(ids(await home({ sort: "tomatometer" }))).toEqual([11, 12, 13, 15, 16]);
    expect(ids(await home({ sort: "popcornmeter" }))).toEqual([11, 12, 13, 15, 16]);
    expect(ids(await home({ sort: "imdb" }))).toEqual([12, 11, 13, 15, 16]);
    expect(ids(await home({ sort: "title" }))[0]).toBe(16); // "Alpha"
    expect((await home()).find((m) => m.tmdbId === 11)!.tomatometer).toMatchObject({ value: 85, count: 60 });
  });
  it("sorts and filters", async () => {
    expect(ids(await home({ sort: "popular" }))).toEqual([12, 11, 13, 15, 16]);
    expect(ids(await home({ genres: [1] }))).toEqual([12]);
    expect(ids(await home({ languages: ["ko"] }))).toEqual([13]);
  });
  it("per-service counts count premieres on that service (and follow the other filters)", async () => {
    const o = await getFilterOptions(db, "US", f(), "home");
    expect(o.services).toEqual([]); // the services list is built from listed (Now) movies: none here
    const counts = await getFilterOptions(db, "US", f({ services: ["netflix"] }), "home");
    expect(counts.genres.map((g) => g.name)).toEqual(["Horror"]);
  });
  it("is empty when nothing is announced", async () => {
    expect(ids(await home({ genres: [2] }))).toEqual([]);
  });
});

describe("movie page", () => {
  it("exposes the announced home date with the service's name", async () => {
    const d = await getMovieDetail(db, 11, { minCritics: 0, minAudience: 0, minVotes: 0 }, "US");
    expect(d!.upcomingHome).toEqual({ date: day(7), serviceName: "Netflix", fallback: false });
    expect((await getMovieDetail(db, 12, { minCritics: 0, minAudience: 0, minVotes: 0 }, "US"))!.upcomingHome).toEqual({ date: day(2), serviceName: null, fallback: false });
    expect((await getMovieDetail(db, 1, { minCritics: 0, minAudience: 0, minVotes: 0 }, "US"))!.upcomingHome).toBeNull();
  });
});
