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
const theaters = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { scope: "theaters", limit: 100 })).items;
const home = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { scope: "home", limit: 100 })).items;
const ids = (items: { tmdbId: number }[]) => items.map((m) => m.tmdbId);

async function movie(id: number, o: Partial<typeof s.movies.$inferInsert> & { genres?: number[] }) {
  const { genres: gs, ...rest } = o;
  await db.insert(s.movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, originalLanguage: "en", tmdbPopularity: 1, ...rest });
  for (const g of gs ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }, { id: 2, name: "Comedy" }]);
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix", sortOrder: 1 }, { key: "hulu", name: "Hulu", sortOrder: 2 }]);
  // Theatrical: 1 soon & obscure, 2 soon & hyped (horror), 3 later (French comedy), 4 opens today (not upcoming), 5 already in theaters now, 6 none
  await movie(1, { upcomingTheatricalDate: day(3), tmdbPopularity: 5, genres: [2] });
  await movie(2, { upcomingTheatricalDate: day(10), tmdbPopularity: 300, genres: [1], trailerKey: "abcdefghijk" });
  await movie(3, { upcomingTheatricalDate: day(40), tmdbPopularity: 50, originalLanguage: "fr", genres: [2] });
  await movie(4, { upcomingTheatricalDate: day(0), tmdbPopularity: 99 });
  await movie(5, { inTheaters: true, usTheatricalDate: day(-4), isListed: true, isAvailable: true });
  await movie(6, { tmdbPopularity: 70 });
  // Same day as 1, more popular
  await movie(7, { upcomingTheatricalDate: day(3), tmdbPopularity: 9 });
  // Home: 11 Netflix premiere, 12 plain digital, 13 Hulu premiere, 14 date today (not upcoming)
  await movie(11, { upcomingHomeDate: day(7), upcomingHomeService: "netflix", tmdbPopularity: 10 });
  await movie(12, { upcomingHomeDate: day(2), tmdbPopularity: 60, genres: [1] });
  await movie(13, { upcomingHomeDate: day(15), upcomingHomeService: "hulu", tmdbPopularity: 8, originalLanguage: "ko" });
  await movie(14, { upcomingHomeDate: day(0), tmdbPopularity: 80 });
});

describe("In Theaters → Coming soon", () => {
  it("lists movies opening after today, soonest first (same day: most popular first); today's opening and others are out", async () => {
    expect(ids(await theaters())).toEqual([7, 1, 2, 3]);
  });
  it("Most anticipated = TMDB popularity", async () => {
    expect(ids(await theaters({ sort: "popular" }))).toEqual([2, 3, 7, 1]);
  });
  it("filters by genre and language; scores and services don't apply", async () => {
    expect(ids(await theaters({ genres: [2] }))).toEqual([1, 3]);
    expect(ids(await theaters({ languages: ["fr"] }))).toEqual([3]);
    expect(ids(await theaters({ minRt: 90, services: ["netflix"], types: ["rent"] }))).toEqual([7, 1, 2, 3]);
    expect(await countMovies(db, f({ languages: ["en"] }), "theaters")).toBe(3);
  });
  it("cards carry the date chip, the week and no service", async () => {
    const items = await theaters();
    expect(items.find((m) => m.tmdbId === 1)!.soon).toMatchObject({ kind: "theaters", date: day(3), service: null });
    expect(items.every((m) => m.soon && m.soon.chip && m.soon.week)).toBe(true);
    expect(items.find((m) => m.tmdbId === 2)!.trailerKey).toBe("abcdefghijk");
  });
  it("the Now view is untouched (in-theater movies only)", async () => {
    const now = await queryMovies(db, { ...f(), when: "now" }, { scope: "theaters", limit: 100 });
    expect(ids(now.items)).toEqual([5]);
    expect(now.items[0].soon).toBeUndefined();
  });
  it("filter options come from upcoming movies", async () => {
    const o = await getFilterOptions(db, f(), "theaters");
    expect(o.genres.map((g) => [g.name, g.movieCount])).toEqual([["Comedy", 2], ["Horror", 1]]);
    expect(o.languages.map((l) => l.code).sort()).toEqual(["en", "fr"]);
  });
});

describe("At Home → Coming soon", () => {
  it("lists movies with an announced home date after today, soonest first", async () => {
    expect(ids(await home())).toEqual([12, 11, 13]);
  });
  it("shows the service when TMDB names one, plain digital otherwise", async () => {
    const items = await home();
    expect(items.find((m) => m.tmdbId === 11)!.soon).toMatchObject({ kind: "home", date: day(7), service: { key: "netflix", name: "Netflix" } });
    expect(items.find((m) => m.tmdbId === 12)!.soon!.service).toBeNull();
  });
  it("services filter: a known service must match; a movie with no known service shows for everyone", async () => {
    expect(ids(await home({ services: ["netflix"] }))).toEqual([12, 11]);
    expect(ids(await home({ services: ["hulu"] }))).toEqual([12, 13]);
    expect(ids(await home({ services: ["netflix", "hulu"] }))).toEqual([12, 11, 13]);
    expect(ids(await home({ services: ["disney-plus"] }))).toEqual([12]);
  });
  it("sorts and filters", async () => {
    expect(ids(await home({ sort: "popular" }))).toEqual([12, 11, 13]);
    expect(ids(await home({ genres: [1] }))).toEqual([12]);
    expect(ids(await home({ languages: ["ko"] }))).toEqual([13]);
    expect(ids(await home({ types: ["rent"], minRt: 90 }))).toEqual([12, 11, 13]); // not applicable on Coming soon
  });
  it("per-service counts count premieres on that service", async () => {
    const o = await getFilterOptions(db, f(), "home");
    expect(o.services).toEqual([]); // the services list is built from listed (Now) movies: none here
    const counts = await getFilterOptions(db, f({ services: ["netflix"] }), "home");
    expect(counts.genres.map((g) => g.name)).toEqual(["Horror"]);
  });
  it("is empty when nothing is announced", async () => {
    expect(ids(await home({ genres: [2] }))).toEqual([]);
  });
});

describe("movie page", () => {
  it("exposes the announced home date with the service's name", async () => {
    const d = await getMovieDetail(db, 11, { minCritics: 0, minAudience: 0, minVotes: 0 });
    expect(d!.upcomingHome).toEqual({ date: day(7), serviceName: "Netflix" });
    expect((await getMovieDetail(db, 12, { minCritics: 0, minAudience: 0, minVotes: 0 }))!.upcomingHome).toEqual({ date: day(2), serviceName: null });
    expect((await getMovieDetail(db, 1, { minCritics: 0, minAudience: 0, minVotes: 0 }))!.upcomingHome).toBeNull();
  });
});
