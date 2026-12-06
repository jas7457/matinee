import { beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { theatricalChip } from "./format";
import { DEFAULT_FILTERS, parseFilters, sortsFor, type MovieFilters } from "./movie-filters";
import { movieStatus, theatersLine } from "./movie-status";
import { countMovies, getFilterOptions, queryMovies } from "./movies-query";

const db = drizzle("memory://", { schema: s });
// Any language unless a test says otherwise (the real default is English only).
// Review-count minimums at "Any" (nothing hidden for having few reviews): most tests here are about other things; the rule has its own tests below.
const f = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], minCritics: 0, minAudience: 0, minVotes: 0, ...o });
const ids = async (o: Partial<MovieFilters> = {}) =>
  (await queryMovies(db, f(o), { country: "US", scope: "theaters", limit: 100 })).items.map((m) => m.tmdbId);

async function movie(
  id: number,
  o: { title: string; theatrical: string | null; theaters?: boolean; lang?: string; pop?: number; genres?: number[]; home?: boolean; listed?: boolean; ratings?: Partial<typeof s.ratings.$inferInsert> },
) {
  await db.insert(s.movies).values({
    tmdbId: id, title: o.title, sortTitle: o.title.toLowerCase().replace(/^(the|a|an) /, ""),
    usTheatricalDate: o.theatrical, firstUsReleaseDate: o.theatrical ?? "2026-01-01", inTheaters: o.theaters ?? true, isAvailable: o.home ?? false, isListed: o.listed ?? false,
    originalLanguage: o.lang ?? "en", tmdbPopularity: o.pop ?? 1,
  });
  if (o.ratings) await db.insert(s.ratings).values({ movieId: id, ...o.ratings });
  for (const g of o.genres ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }, { id: 2, name: "Comedy" }]);
  // 20: newest, popular, great reviews, horror
  await movie(20, { title: "The Zebra", theatrical: "2026-11-20", pop: 300, genres: [1], ratings: { rtCritic: 90, rtCriticCount: 100, rtAudience: 80, rtAudienceCount: 2000, imdbRating: 7.5, imdbVotes: 5000 } });
  // 21: older, also at home, comedy, French
  await movie(21, { title: "Apple", theatrical: "2026-10-10", pop: 50, genres: [2], home: true, listed: true, lang: "fr", ratings: { rtCritic: 70, rtCriticCount: 40, imdbRating: 8.2, imdbVotes: 9000 } });
  // 22: same day as 20, less popular, no ratings
  await movie(22, { title: "Banana", theatrical: "2026-11-20", pop: 20, genres: [1, 2] });
  // 23: no theatrical date
  await movie(23, { title: "Date", theatrical: null, pop: 5 });
  // 24: dropped out of theaters (flag off) but listed at home
  await movie(24, { title: "Gone", theatrical: "2026-09-01", theaters: false, home: true, listed: true });
});

describe("Theaters page query", () => {
  it("lists only in-theater movies, newest US theatrical date first (ties: higher id first), nulls last", async () => {
    expect(await ids()).toEqual([22, 20, 21, 23]);
  });
  it("counts the same set", async () => {
    expect(await countMovies(db, f(), "US", "theaters")).toBe(4);
    expect(await countMovies(db, f({ languages: ["en"] }), "US", "theaters")).toBe(3);
  });
  it("ignores services and 'how you watch' (they don't apply there)", async () => {
    expect(await ids({ services: ["netflix"], types: ["rent"] })).toEqual([22, 20, 21, 23]);
  });
  it("sorts by popularity, A–Z and scores (below-threshold scores count as none)", async () => {
    expect(await ids({ sort: "popular" })).toEqual([20, 21, 22, 23]);
    expect(await ids({ sort: "title" })).toEqual([21, 22, 23, 20]); // Apple, Banana, Date, Zebra
    // One minimum at a time ("Any" for the others keeps a title that has that score at all); 22 and 23 have no ratings, so they are hidden then.
    expect(await ids({ sort: "tomatometer", minCritics: 50 })).toEqual([20, 21]);
    expect(await ids({ sort: "imdb", minVotes: 6000 })).toEqual([21, 20]);
  });
  it("filters by language, genre and minimum scores", async () => {
    expect(await ids({ languages: ["en"] })).toEqual([22, 20, 23]);
    expect(await ids({ languages: ["fr"] })).toEqual([21]);
    expect(await ids({ genres: [1] })).toEqual([22, 20]);
    expect(await ids({ minRt: 80 })).toEqual([20]);
    expect(await ids({ minImdb: 8 })).toEqual([21]);
  });
  it("one plain list, newest theatrical date first (no rail split)", async () => {
    expect(await ids({})).toEqual([22, 20, 21, 23]);
  });
  it("marks movies that are also at home, and has theatrical chip labels", async () => {
    const { items } = await queryMovies(db, f(), { country: "US", scope: "theaters", limit: 100 });
    expect(items.find((m) => m.tmdbId === 21)!.atHome).toBe(true);
    expect(items.find((m) => m.tmdbId === 20)!.atHome).toBe(false);
    expect(items.find((m) => m.tmdbId === 23)!.theatersLabel).toBe("Date TBA");
  });
  it("the home list is unaffected: listed movies only, whether or not they're in theaters", async () => {
    const home = (await queryMovies(db, f(), { country: "US", limit: 100 })).items.map((m) => m.tmdbId).sort();
    expect(home).toEqual([21, 24]);
  });
  it("filter options come from in-theater movies and have no services", async () => {
    const o = await getFilterOptions(db, "US", f(), "theaters");
    expect(o.services).toEqual([]);
    expect(o.genres.map((g) => [g.name, g.movieCount])).toEqual([["Comedy", 2], ["Horror", 2]]);
    expect(o.languages.map((l) => l.code).sort()).toEqual(["en", "fr"]);
  });
});

describe("Theaters sorts in the URL", () => {
  it("accepts 'popular' on the Theaters page only; 'theatrical' only on Home", () => {
    expect(parseFilters({ sort: "popular" }, "theaters").sort).toBe("popular");
    expect(parseFilters({ sort: "popular" }).sort).toBe("newest");
    expect(parseFilters({ sort: "theatrical" }, "theaters").sort).toBe("newest");
    expect(parseFilters({ sort: "theatrical" }).sort).toBe("theatrical");
    expect(sortsFor("theaters")[0]).toEqual({ key: "newest", label: "Newest in theaters" });
  });
});

describe("theatricalChip", () => {
  const today = "2026-11-23";
  it("says Today / Yesterday / N days ago for the last week, then 'Opened <date>'", () => {
    expect(theatricalChip("2026-11-23", today)).toEqual({ label: "Today", recent: true });
    expect(theatricalChip("2026-11-22", today)).toEqual({ label: "Yesterday", recent: true });
    expect(theatricalChip("2026-11-20", today)).toEqual({ label: "3 days ago", recent: true });
    expect(theatricalChip("2026-11-16", today)).toEqual({ label: "7 days ago", recent: true });
    expect(theatricalChip("2026-11-15", today)).toEqual({ label: "Opened Nov 15", recent: false });
    expect(theatricalChip("2025-12-05", today)).toEqual({ label: "Opened Dec 5, 2025", recent: false });
    expect(theatricalChip("2026-11-24", today).label).toBe("Opens tomorrow");
    expect(theatricalChip("2026-11-29", today).label).toBe("Opens Nov 29");
    expect(theatricalChip(null, today).label).toBe("Date TBA");
  });
});

describe("movie page status", () => {
  it("in theaters, at home, both, upcoming", () => {
    const base = { inTheaters: false, isAvailable: false, homeReleaseDate: null as string | null };
    expect(movieStatus({ ...base, inTheaters: true }, "2026-11-23")).toBe("theaters");
    expect(movieStatus({ ...base, inTheaters: true, isAvailable: true }, "2026-11-23")).toBe("theaters+home");
    expect(movieStatus({ ...base, isAvailable: true }, "2026-11-23")).toBe("home");
    expect(movieStatus({ ...base, homeReleaseDate: "2026-12-01" }, "2026-11-23")).toBe("upcoming");
    expect(movieStatus(base, "2026-11-23")).toBe("none");
    expect(theatersLine({ inTheaters: true, usTheatricalDate: "2026-11-20" }, "2026-11-23")).toBe("In theaters now · opened Nov 20");
    expect(theatersLine({ inTheaters: false, usTheatricalDate: "2026-11-20" })).toBeNull();
  });
});
