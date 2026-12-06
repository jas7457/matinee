import { beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { countMovies, getFilterOptions, getMoviesByIds, getSimilarMovies, queryMovies } from "./movies-query";
import { DEFAULT_FILTERS, DEFAULT_THRESHOLDS, parseFilters, type MovieFilters } from "./movie-filters";

const db = drizzle("memory://", { schema: s });
/** Review-count minimums at "Any" (nothing is hidden for having few reviews): most tests here are about other filters. The rule has its own describe below. */
const ANY = { minCritics: 0, minAudience: 0, minVotes: 0 };
const f = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, ...ANY, ...o });
const DEFAULTS = { minCritics: DEFAULT_THRESHOLDS.minCritics, minAudience: DEFAULT_THRESHOLDS.minAudience, minVotes: DEFAULT_THRESHOLDS.minVotes };
const ids = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { country: "US", limit: 100 })).items.map((m) => m.tmdbId);

type R = Partial<typeof s.ratings.$inferInsert>;
async function movie(
  id: number,
  o: { title?: string; lang?: string; home?: string | null; theatrical?: string | null; /** First US release (default: the theatrical date, else 2026-01-01). */ first?: string; listed?: boolean; genres?: number[]; offers?: [number, s.AvailabilityType][]; ratings?: R },
) {
  const title = o.title ?? `Movie ${id}`;
  await db.insert(s.movies).values({
    tmdbId: id, title, sortTitle: title.toLowerCase().replace(/^(the|a|an) /, ""),
    homeReleaseDate: o.home === undefined ? "2026-03-01" : o.home,
    usTheatricalDate: o.theatrical ?? null, firstUsReleaseDate: o.first ?? o.theatrical ?? "2026-01-01", isListed: o.listed ?? true, isAvailable: true,
    originalLanguage: o.lang ?? "en",
  });
  if (o.ratings) await db.insert(s.ratings).values({ movieId: id, ...o.ratings });
  for (const g of o.genres ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
  for (const [p, t] of o.offers ?? []) await db.insert(s.availability).values({ movieId: id, providerId: p, type: t });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }, { id: 2, name: "Comedy" }, { id: 3, name: "Drama" }]);
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix" }, { key: "tubi", name: "Tubi" }, { key: "amazon", name: "Amazon" }]);
  await db.insert(s.providers).values([
    { id: 1, name: "Netflix", serviceKey: "netflix" },
    { id: 2, name: "Netflix Standard with Ads", serviceKey: "netflix" },
    { id: 3, name: "Tubi", serviceKey: "tubi" },
    { id: 4, name: "Amazon", serviceKey: "amazon" },
  ]);
  // 10: great, well-reviewed, Netflix sub, horror
  await movie(10, { title: "The Zebra", home: "2026-03-10", theatrical: "2026-01-10", genres: [1], offers: [[1, "flatrate"]], ratings: { rtCritic: 90, rtCriticCount: 100, rtAudience: 85, rtAudienceCount: 2000, imdbRating: 8.1, imdbVotes: 50000 } });
  // 11: 100% from 2 reviews (below threshold), Tubi free, comedy
  await movie(11, { title: "Apple", home: "2026-03-20", theatrical: "2026-02-01", genres: [2], offers: [[3, "ads"]], ratings: { rtCritic: 100, rtCriticCount: 2, imdbRating: 9.5, imdbVotes: 10 } });
  // 12: no ratings row; rent on Amazon + buy, horror + comedy
  await movie(12, { title: "A Banana", home: "2026-03-15", theatrical: "2026-03-01", genres: [1, 2], offers: [[4, "rent"], [4, "buy"]] });
  // 13: mid scores, Netflix ads-tier provider
  await movie(13, { title: "Cherry", home: "2026-03-10", theatrical: "2026-01-10", genres: [3], offers: [[2, "flatrate"]], ratings: { rtCritic: 60, rtCriticCount: 40, rtAudience: 70, rtAudienceCount: 800, imdbRating: 6.5, imdbVotes: 3000 } });
  await db.insert(s.watchLinks).values([
    { movieId: 12, serviceKey: "amazon", type: "buy", link: "https://www.amazon.com/gp/video/detail/BANANA" },
    { movieId: 13, serviceKey: "netflix", type: "flatrate", link: "https://www.netflix.com/title/13" },
  ]);
  // 14: not listed
  await movie(14, { listed: false, offers: [[1, "flatrate"]], ratings: { rtCritic: 99, rtCriticCount: 300 } });
  // 15: no home date
  await movie(15, { title: "Date", home: null, offers: [[1, "flatrate"]] });
});

describe("queryMovies", () => {
  it("lists only listed movies, newest first with tmdbId tiebreak", async () => {
    // 11 (03-20), 12 (03-15), then 13/10 tie on 03-10 → higher id first, null home last
    expect(await ids()).toEqual([11, 12, 13, 10, 15]);
  });

  it("sorts by theatrical date desc, nulls last", async () => {
    expect(await ids({ sort: "theatrical" })).toEqual([12, 11, 13, 10, 15]);
  });

  it("sorts A–Z ignoring leading articles", async () => {
    expect(await ids({ sort: "title" })).toEqual([11, 12, 13, 15, 10]); // Apple, Banana, Cherry, Date, Zebra
  });

  it("treats below-threshold scores as no score when sorting", async () => {
    // Movie 11's 100% (2 reviews) must not top the list.
    // One minimum at a time (the other two stay "Any": a title with that score at all stays), so only the sort is under test.
    // 12 and 15 have no ratings at all: with any minimum set they are hidden (see "review-count rule" below).
    expect(await ids({ sort: "tomatometer", minCritics: 20 })).toEqual([10, 13, 11]);
    expect(await ids({ sort: "imdb", minVotes: 1000 })).toEqual([10, 13, 11]);
    expect(await ids({ sort: "popcornmeter", minAudience: 500 })).toEqual([10, 13, 11]);
  });

  it("honours configurable thresholds", async () => {
    expect((await ids({ sort: "tomatometer", minCritics: 1 }))[0]).toBe(11);
  });

  it("filters by min score using only above-threshold scores", async () => {
    expect(await ids({ ...DEFAULTS, minRt: 80 })).toEqual([10]);
    expect(await ids({ ...DEFAULTS, minRt: 80, minCritics: 0 })).toEqual([11, 10]);
    expect(await ids({ ...DEFAULTS, minPop: 75 })).toEqual([10]);
    expect(await ids({ ...DEFAULTS, minImdb: 6 })).toEqual([13, 10]);
  });

  it("counts a score exactly at its threshold, and IMDb below-threshold is excluded", async () => {
    expect(await ids({ ...DEFAULTS, minRt: 90, minCritics: 100 })).toEqual([10]);
    expect(await ids({ ...DEFAULTS, minRt: 90, minCritics: 101 })).toEqual([]);
    expect(await ids({ ...DEFAULTS, minPop: 85, minAudience: 2000 })).toEqual([10]);
    expect(await ids({ ...DEFAULTS, minPop: 85, minAudience: 2001 })).toEqual([]);
    expect(await ids({ ...DEFAULTS, minImdb: 9 })).toEqual([]); // 11's 9.5 has only 10 votes
    expect(await ids({ ...DEFAULTS, minImdb: 9, minVotes: 10 })).toEqual([11]);
  });

  it("filters by service (merging provider variants)", async () => {
    expect(await ids({ services: ["netflix"] })).toEqual([13, 10, 15]);
    expect(await ids({ services: ["netflix", "tubi"] })).toEqual([11, 13, 10, 15]);
  });

  it("filters by availability type", async () => {
    expect(await ids({ types: ["subscription"] })).toEqual([13, 10, 15]);
    expect(await ids({ types: ["free"] })).toEqual([11]);
    expect(await ids({ types: ["rent"] })).toEqual([12]);
    expect(await ids({ types: ["buy", "free"] })).toEqual([11, 12]);
  });

  it("matches services and types on the same offer", async () => {
    expect(await ids({ services: ["amazon"], types: ["subscription"] })).toEqual([]);
    expect(await ids({ services: ["amazon"], types: ["rent"] })).toEqual([12]);
  });

  it("matches ANY selected genre", async () => {
    expect(await ids({ genres: [1] })).toEqual([12, 10]);
    expect(await ids({ genres: [1, 3] })).toEqual([12, 13, 10]);
  });

  it("returns card data: scores, faded flag, genres, grouped services", async () => {
    const { items } = await queryMovies(db, f({ genres: [1] }), { country: "US", limit: 100 });
    const banana = items.find((m) => m.tmdbId === 12)!;
    expect(banana.genres).toEqual(["Comedy", "Horror"]);
    expect(banana.tomatometer).toEqual({ value: null, count: null, faded: false });
    // No "rent" link, so that tile falls back to any link for the service (the buy page).
    const amazon = { key: "amazon", name: "Amazon", logoPath: null, url: "https://www.amazon.com/gp/video/detail/BANANA", direct: true };
    expect(banana.where).toEqual([{ type: "rent", services: [amazon] }, { type: "buy", services: [amazon] }]);
    const all2 = (await queryMovies(db, f(), { country: "US", limit: 100 })).items;
    // Direct link when we have one; TMDB's watch page when we don't.
    expect(all2.find((m) => m.tmdbId === 13)!.where[0].services[0]).toMatchObject({ key: "netflix", url: "https://www.netflix.com/title/13", direct: true });
    expect(all2.find((m) => m.tmdbId === 10)!.where[0].services[0]).toMatchObject({ key: "netflix", url: "https://www.themoviedb.org/movie/10/watch?locale=US", direct: false });
    // An explicit lookup shows everything (the list itself would hide 11 under these minimums).
    const all = await getMoviesByIds(db, [10, 11], f(DEFAULTS), { country: "US" });
    expect(all.find((m) => m.tmdbId === 11)!.tomatometer).toEqual({ value: 100, count: 2, faded: true });
    expect(all.find((m) => m.tmdbId === 10)!.tomatometer.faded).toBe(false);
  });

  it("paginates with offset without gaps or repeats", async () => {
    const p1 = await queryMovies(db, f(), { country: "US", limit: 2, offset: 0 });
    const p2 = await queryMovies(db, f(), { country: "US", limit: 2, offset: 2 });
    const p3 = await queryMovies(db, f(), { country: "US", limit: 2, offset: 4 });
    expect(p1.hasMore).toBe(true);
    expect(p3.hasMore).toBe(false);
    expect([...p1.items, ...p2.items, ...p3.items].map((m) => m.tmdbId)).toEqual([11, 12, 13, 10, 15]);
  });
});

describe("one plain list, totals", () => {
  it("newest first is one list (no rail split): newest home date first, undated last", async () => {
    // 11 (03-20), 12 (03-15), 13 + 10 (03-10), 15 (no date)
    expect((await queryMovies(db, f(), { country: "US" })).items.map((m) => m.tmdbId)).toEqual([11, 12, 13, 10, 15]);
  });

  it("homeLabel is computed on the server; posterColor passes through only when valid", async () => {
    await db.update(s.movies).set({ posterColor: "#aabbcc" }).where(inArray(s.movies.tmdbId, [10]));
    await db.update(s.movies).set({ posterColor: "javascript:evil" }).where(inArray(s.movies.tmdbId, [11]));
    const { items } = await queryMovies(db, f(), { country: "US", limit: 100 });
    expect(items.find((m) => m.tmdbId === 10)!.posterColor).toBe("#aabbcc");
    expect(items.find((m) => m.tmdbId === 11)!.posterColor).toBeNull();
    expect(items.find((m) => m.tmdbId === 15)!.homeLabel).toBe("Date TBA");
    expect(items.find((m) => m.tmdbId === 10)!.homeLabel).toMatch(/^Mar 10/);
  });

  it("card data carries a valid trailer key, else null", async () => {
    await db.update(s.movies).set({ trailerKey: "dQw4w9WgXcQ" }).where(inArray(s.movies.tmdbId, [10]));
    await db.update(s.movies).set({ trailerKey: "bad key&x" }).where(inArray(s.movies.tmdbId, [11]));
    const { items } = await queryMovies(db, f(), { country: "US", limit: 100 });
    expect(items.find((m) => m.tmdbId === 10)!.trailerKey).toBe("dQw4w9WgXcQ");
    expect(items.find((m) => m.tmdbId === 11)!.trailerKey).toBeNull();
    expect(items.find((m) => m.tmdbId === 12)!.trailerKey).toBeNull();
    expect((await getMoviesByIds(db, [10], f(), { country: "US" }))[0].trailerKey).toBe("dQw4w9WgXcQ");
  });

  it("countMovies counts every match", async () => {
    expect(await countMovies(db, f(), "US")).toBe(5);
    expect(await countMovies(db, f({ genres: [1] }), "US")).toBe(2);
    expect(await countMovies(db, f({ ...DEFAULTS, minRt: 80 }), "US")).toBe(1);
  });

  it("getMoviesByIds keeps the order given and skips unlisted movies", async () => {
    const items = await getMoviesByIds(db, [13, 14, 10, 12], f(), { country: "US" });
    expect(items.map((m) => m.tmdbId)).toEqual([13, 10, 12]);
    expect(await getMoviesByIds(db, [], f(), { country: "US" })).toEqual([]);
  });

  it("service counts honour the other filters but not the services filter", async () => {
    const all = await getFilterOptions(db, "US", f());
    expect(Object.fromEntries(all.services.map((x) => [x.key, x.matchCount]))).toEqual({ netflix: 3, tubi: 1, amazon: 1 });
    const horror = await getFilterOptions(db, "US", f({ genres: [1], services: ["tubi"] }));
    expect(Object.fromEntries(horror.services.map((x) => [x.key, x.matchCount]))).toEqual({ netflix: 1, tubi: 0, amazon: 1 });
    const rent = await getFilterOptions(db, "US", f({ types: ["rent"] }));
    expect(Object.fromEntries(rent.services.map((x) => [x.key, x.matchCount]))).toEqual({ netflix: 0, tubi: 0, amazon: 1 });
  });
});

describe("getSimilarMovies", () => {
  it("prefers TMDB's picks that we list, then shared genres; never itself or unlisted", async () => {
    const me = { tmdbId: 10, originalLanguage: "en", genreIds: [1] }; // Horror
    const out = await getSimilarMovies(db, me, { recommended: [13, 14, 999], similar: [] }, f(), "US");
    // 13 (Drama) is recommended so it leads; 14 is unlisted; then 12 shares Horror.
    expect(out.map((m) => m.tmdbId)).toEqual([13, 12]);
    expect(await getSimilarMovies(db, { ...me, genreIds: [] }, { recommended: [], similar: [] }, f(), "US")).toEqual([]);
  });
});

describe("language filter", () => {
  it("defaults to English; lang=all shows everything; specific codes match any", async () => {
    await movie(20, { title: "Spanish film", lang: "es" });
    await movie(21, { title: "Korean film", lang: "ko" });
    try {
      expect(await ids()).not.toContain(20);
      expect(await ids({ languages: [] })).toEqual(expect.arrayContaining([20, 21, 10]));
      const esKo = await ids({ languages: ["es", "ko"] });
      expect(esKo.sort()).toEqual([20, 21]);
    } finally {
      await db.delete(s.movies).where(inArray(s.movies.tmdbId, [20, 21]));
    }
  });
});

describe("parseFilters", () => {
  it("languages: missing = English, all/empty = any, junk falls back to English", () => {
    expect(parseFilters({}).languages).toEqual(["en"]);
    expect(parseFilters({ lang: "all" }).languages).toEqual([]);
    expect(parseFilters({ lang: "es,ko" }).languages).toEqual(["es", "ko"]);
    expect(parseFilters({ lang: "<script>" }).languages).toEqual(["en"]);
  });

  it("parses and sanitises", () => {
    const p = parseFilters({ services: "netflix,hulu", types: "free,bogus", genres: "1,x,2", rt: "70", sort: "nope", critics: "50" });
    expect(p).toMatchObject({ services: ["netflix", "hulu"], types: ["free"], genres: [1, 2], minRt: 70, sort: "newest", minCritics: 50, minAudience: DEFAULT_THRESHOLDS.minAudience, minVotes: DEFAULT_THRESHOLDS.minVotes });
  });
});
