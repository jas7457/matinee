import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { todayIn } from "./countries";
import { addDays } from "./format";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { countMovies, getFilterOptions, getMovieDetail, getMoviesByIds, getSimilarMovies, loadGenresAndWhere, queryMovies } from "./movies-query";
import { getKnownMovies } from "./search-db";
import { tmdbShowWatchUrl } from "./show-format";
import { DEFAULT_SHOW_FILTERS } from "./show-filters";
import { countShows, getShowDetail, getShowFilterOptions, getShowsByIds, queryShows } from "./shows-query";
import { tmdbWatchUrl } from "./watch-links";

/** Two countries in one database: a title is listed, dated and offered per country (docs/country-plan.md). */
const db = drizzle("memory://", { schema: s });
const T = { minCritics: 0, minAudience: 0, minVotes: 0 };
type Country = "US" | "CA";
const f = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, ...o });
const ids = async (country: Country, o: Partial<MovieFilters> = {}, scope: "home" | "theaters" = "home") => (await queryMovies(db, f(o), { country, scope, limit: 100 })).items.map((m) => m.tmdbId);
const sids = async (country: Country, o: Partial<typeof DEFAULT_SHOW_FILTERS> = {}, scope: "now" | "soon" = "now") => (await queryShows(db, { ...DEFAULT_SHOW_FILTERS, ...o }, scope, 1, { country, limit: 100 })).items.map((m) => m.tmdbId);
const caToday = todayIn("CA");

/** The US row comes from the legacy columns (a trigger); other countries are written like the sync does. */
async function movie(id: number, title: string, us: Partial<typeof s.movies.$inferInsert> = {}) {
  await db.insert(s.movies).values({ tmdbId: id, title, sortTitle: title.toLowerCase(), originalLanguage: "en", runtime: 100, ...us });
}
const caRow = (id: number, o: Partial<typeof s.titleCountry.$inferInsert> = {}) =>
  db.insert(s.titleCountry).values({ mediaType: "movie", tmdbId: id, country: "CA", isAvailable: true, isListed: true, homeReleaseDate: "2026-03-10", firstReleaseDate: "2026-01-01", ...o });
const offer = (id: number, provider: number, country: Country, type: s.AvailabilityType = "flatrate") => db.insert(s.availability).values({ movieId: id, providerId: provider, type, country });

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }]);
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix" }, { key: "crave", name: "Crave" }, { key: "hulu", name: "Hulu" }]);
  await db.insert(s.providers).values([{ id: 1, name: "Netflix", serviceKey: "netflix" }, { id: 2, name: "Crave", serviceKey: "crave" }, { id: 3, name: "Hulu", serviceKey: "hulu" }]);
  const us = { isListed: true, isAvailable: true, firstUsReleaseDate: "2026-01-01" };

  await movie(1, "Both", { ...us, homeReleaseDate: "2026-03-01" }); // CA date is the US one (a fallback)
  await caRow(1, { homeReleaseDate: "2026-03-01", homeDateFallback: true });
  await offer(1, 1, "US"); await offer(1, 1, "CA");
  await db.insert(s.movieGenres).values({ movieId: 1, genreId: 1 });
  await db.insert(s.watchLinks).values({ movieId: 1, serviceKey: "netflix", type: "flatrate", link: "https://www.netflix.com/title/1", country: "US" });

  await movie(2, "UsOnly", { ...us, homeReleaseDate: "2026-03-05" });
  await offer(2, 3, "US");
  await db.insert(s.movieGenres).values({ movieId: 2, genreId: 1 });

  await movie(3, "CaOnly", { isListed: false, isAvailable: false });
  await caRow(3);
  await offer(3, 2, "CA");
  await db.insert(s.movieGenres).values({ movieId: 3, genreId: 1 });

  await movie(4, "TheatersCa", { isListed: false, isAvailable: false });
  await caRow(4, { isAvailable: false, isListed: false, inTheaters: true, inTheatersSince: addDays(caToday, -3), theatricalDate: addDays(caToday, -3), homeReleaseDate: null });
  await movie(5, "TheatersUs", { isListed: false, isAvailable: false, inTheaters: true, inTheatersSince: addDays(caToday, -2), usTheatricalDate: addDays(caToday, -2) });

  await movie(6, "SoonCa", { isListed: false, isAvailable: false });
  await caRow(6, { isAvailable: false, isListed: false, homeReleaseDate: null, upcomingHomeDate: addDays(caToday, 10), upcomingHomeFallback: true, upcomingHomeService: "netflix" });
  await movie(7, "SoonUs", { isListed: false, isAvailable: false, upcomingHomeDate: addDays(caToday, 12) });
});

describe("browse is per country", () => {
  it("At Home lists what is listed in the viewer's country, newest first by that country's home date", async () => {
    expect(await ids("US")).toEqual([2, 1]);
    expect(await ids("CA")).toEqual([3, 1]);
    expect(await countMovies(db, f(), "US")).toBe(2);
    expect(await countMovies(db, f(), "CA")).toBe(2);
  });

  it("the services filter looks at the country's own offers (a service nobody has there matches nothing)", async () => {
    expect(await ids("US", { services: ["hulu"] })).toEqual([2]);
    expect(await ids("CA", { services: ["hulu"] })).toEqual([]);
    expect(await ids("CA", { services: ["crave"] })).toEqual([3]);
    expect(await ids("US", { services: ["crave"] })).toEqual([]);
  });

  it("a featured service is on every country's strip (with no titles: 0), whatever else is there", async () => {
    await db.insert(s.services).values({ key: "disney-plus", name: "Disney+", isFeatured: true });
    try {
      for (const c of ["US", "CA"] as const) {
        expect((await getFilterOptions(db, c, f())).services.find((x) => x.key === "disney-plus")).toMatchObject({ isFeatured: true, matchCount: 0 });
        expect((await getShowFilterOptions(db, c, DEFAULT_SHOW_FILTERS)).services.find((x) => x.key === "disney-plus")).toMatchObject({ isFeatured: true, matchCount: 0 });
      }
      // Services that aren't featured still follow the data...
      expect((await getFilterOptions(db, "CA", f())).services.map((x) => x.key)).not.toContain("hulu");
      // ...except one the person already picked: it stays, under its real name (not its slug), with nothing in this country.
      const picked = (await getFilterOptions(db, "CA", f({ services: ["hulu"] }))).services.find((x) => x.key === "hulu");
      expect(picked).toMatchObject({ name: "Hulu", matchCount: 0 });
      expect((await getFilterOptions(db, "CA", undefined, "home", null, ["hulu"])).services.find((x) => x.key === "hulu")?.name).toBe("Hulu"); // Settings → Browsing
      expect((await getShowFilterOptions(db, "CA", { ...DEFAULT_SHOW_FILTERS, services: ["hulu"] })).services.find((x) => x.key === "hulu")?.name).toBe("Hulu");
    } finally {
      await db.delete(s.services).where(eq(s.services.key, "disney-plus"));
    }
  });

  it("the services strip offers only services with listed titles in the country, with that country's counts", async () => {
    const us = await getFilterOptions(db, "US", f());
    const ca = await getFilterOptions(db, "CA", f());
    expect(us.services.map((x) => [x.key, x.matchCount]).sort()).toEqual([["hulu", 1], ["netflix", 1]]);
    expect(ca.services.map((x) => [x.key, x.matchCount]).sort()).toEqual([["crave", 1], ["netflix", 1]]);
    expect(ca.genres).toEqual([{ id: 1, name: "Horror", movieCount: 2 }]);
  });

  it("In Theaters is the country's own flag and dates", async () => {
    expect(await ids("US", {}, "theaters")).toEqual([5]);
    expect(await ids("CA", {}, "theaters")).toEqual([4]);
    expect(await countMovies(db, f(), "CA", "theaters")).toBe(1);
  });

  it("Coming soon is the country's own announced date, and says when it is the reference country's", async () => {
    const soon = (c: Country) => queryMovies(db, f({ when: "soon" }), { country: c, limit: 50 });
    const ca = await soon("CA");
    expect(ca.items.map((m) => m.tmdbId)).toEqual([6]);
    expect(ca.items[0].soon).toMatchObject({ kind: "home", date: addDays(caToday, 10), fallback: true, service: { key: "netflix" } });
    const us = await soon("US");
    expect(us.items.map((m) => m.tmdbId)).toEqual([7]);
    expect(us.items[0].soon?.fallback).toBe(false);
  });

  it("a date borrowed from the reference country is flagged on the card; the country's own and the US's never are", async () => {
    const ca = (await queryMovies(db, f(), { country: "CA", limit: 10 })).items;
    expect(ca.find((m) => m.tmdbId === 1)?.homeFallback).toBe(true);
    expect(ca.find((m) => m.tmdbId === 3)?.homeFallback).toBe(false);
    const us = (await queryMovies(db, f(), { country: "US", limit: 10 })).items;
    expect(us.every((m) => !m.homeFallback)).toBe(true);
  });
});

describe("a film that played in US theaters but has no Canadian theatrical date", () => {
  it("is marked as having played in theaters elsewhere (so the UI never says 'streaming only'); never for the US or a title without any theatrical date", async () => {
    await db.update(s.movies).set({ usTheatricalDate: "2026-02-01" }).where(eq(s.movies.tmdbId, 1)); // the trigger mirrors it onto the US row
    try {
      const ca = (await queryMovies(db, f(), { country: "CA", limit: 10 })).items;
      expect(ca.find((m) => m.tmdbId === 1)).toMatchObject({ usTheatricalDate: null, theatricalElsewhere: true });
      expect(ca.find((m) => m.tmdbId === 3)?.theatricalElsewhere).toBe(false); // no theatrical date anywhere: really streaming only
      expect((await queryMovies(db, f(), { country: "US", limit: 10 })).items.every((m) => !m.theatricalElsewhere)).toBe(true);
      expect((await getMovieDetail(db, 1, T, "CA"))?.theatricalElsewhere).toBe(true);
      expect((await getMovieDetail(db, 1, T, "US"))?.theatricalElsewhere).toBe(false);
    } finally {
      await db.update(s.movies).set({ usTheatricalDate: null }).where(eq(s.movies.tmdbId, 1));
    }
  });
});

describe("where to watch is per country", () => {
  it("offers and direct links are the country's; the fallback link opens TMDB's page for that country", async () => {
    const us = await loadGenresAndWhere(db, [1], "US");
    const ca = await loadGenresAndWhere(db, [1], "CA");
    expect(us.whereFor(1)[0].services[0]).toMatchObject({ key: "netflix", url: "https://www.netflix.com/title/1", direct: true });
    expect(ca.whereFor(1)[0].services[0]).toMatchObject({ key: "netflix", url: "https://www.themoviedb.org/movie/1/watch?locale=CA", direct: false });
    expect((await loadGenresAndWhere(db, [3], "US")).whereFor(3)).toEqual([]);
    expect((await loadGenresAndWhere(db, [3], "CA")).whereFor(3)[0].services[0].key).toBe("crave");
    expect(tmdbWatchUrl(9, "US")).toContain("locale=US");
    expect(tmdbShowWatchUrl(9, "CA")).toBe("https://www.themoviedb.org/tv/9/watch?locale=CA");
  });

  it("the movie page's detail reads the viewer's country: no row there means not listed and not streaming", async () => {
    const us = await getMovieDetail(db, 3, T, "US");
    expect(us).toMatchObject({ isListed: false, isAvailable: false, where: [] });
    const ca = await getMovieDetail(db, 3, T, "CA");
    expect(ca).toMatchObject({ isListed: true, isAvailable: true, homeDateFallback: false });
    expect(ca!.where[0].services[0].key).toBe("crave");
    expect((await getMovieDetail(db, 1, T, "CA"))!.homeDateFallback).toBe(true);
    expect((await getMovieDetail(db, 4, T, "CA"))).toMatchObject({ inTheaters: true });
    expect((await getMovieDetail(db, 4, T, "US"))).toMatchObject({ inTheaters: false });
  });

  it("lookups by id skip titles unlisted in the country unless asked, and still show them (with no offers) when asked", async () => {
    expect((await getMoviesByIds(db, [1, 2, 3], T, { country: "CA" })).map((m) => m.tmdbId)).toEqual([1, 3]);
    const all = await getMoviesByIds(db, [1, 2, 3], T, { country: "CA", includeUnlisted: true });
    expect(all.map((m) => m.tmdbId)).toEqual([1, 2, 3]);
    expect(all.find((m) => m.tmdbId === 2)).toMatchObject({ where: [], atHome: false });
  });

  it("search knows what is listed and available in the viewer's country", async () => {
    const us = await getKnownMovies(db, [2, 3], T, "US");
    const ca = await getKnownMovies(db, [2, 3], T, "CA");
    expect(us.get(2)!.isListed).toBe(true);
    expect(us.get(3)!.isListed).toBe(false);
    expect(ca.get(2)!.isListed).toBe(false);
    expect(ca.get(3)!.item.where[0].services[0].key).toBe("crave");
  });

  it("More like this only offers titles listed in the viewer's country", async () => {
    const sim = (c: Country) => getSimilarMovies(db, { tmdbId: 99, originalLanguage: "en", genreIds: [1] }, { recommended: [], similar: [] }, T, c, 10);
    expect((await sim("US")).map((m) => m.tmdbId).sort()).toEqual([1, 2]);
    expect((await sim("CA")).map((m) => m.tmdbId).sort()).toEqual([1, 3]);
  });
});

describe("TV is per country too", () => {
  beforeAll(async () => {
    const show = (id: number, name: string, o: Partial<typeof s.shows.$inferInsert> = {}) =>
      db.insert(s.shows).values({ tmdbId: id, name, sortName: name.toLowerCase(), originalLanguage: "en", latestSeasonAirDate: "2026-02-01", firstAirDate: "2020-01-01", ...o });
    const tc = (id: number, country: Country, o: Partial<typeof s.titleCountry.$inferInsert> = {}) =>
      db.insert(s.titleCountry).values({ mediaType: "tv", tmdbId: id, country, isAvailable: true, isListed: true, ...o }).onConflictDoUpdate({ target: [s.titleCountry.mediaType, s.titleCountry.tmdbId, s.titleCountry.country], set: { isAvailable: true, isListed: true, ...o } });
    await show(101, "ShowBoth", { isAvailable: true, isListed: true, contentRating: "TV-MA" });
    await tc(101, "CA", { certification: "18+" });
    await db.insert(s.showAvailability).values([{ showId: 101, providerId: 1, type: "flatrate", country: "US" }, { showId: 101, providerId: 2, type: "flatrate", country: "CA" }]);
    await show(102, "ShowUsOnly", { isAvailable: true, isListed: true, latestSeasonAirDate: "2026-04-01" });
    await db.insert(s.showAvailability).values({ showId: 102, providerId: 3, type: "flatrate", country: "US" });
    await show(103, "ShowCaSoon", { isAvailable: false, isListed: false, nextSeasonAirDate: addDays(caToday, 20), nextSeasonNumber: 2 });
    await tc(103, "CA", { isAvailable: false });
  });

  it("Now, Coming soon, counts and the services strip follow the viewer's country", async () => {
    expect(await sids("US")).toEqual([102, 101]);
    expect(await sids("CA")).toEqual([101]);
    expect(await sids("CA", {}, "soon")).toEqual([103]);
    expect(await sids("US", {}, "soon")).toEqual([]);
    expect(await countShows(db, DEFAULT_SHOW_FILTERS, "CA")).toBe(1);
    expect((await getShowFilterOptions(db, "CA", DEFAULT_SHOW_FILTERS)).services.map((x) => x.key)).toEqual(["crave"]);
    expect((await getShowFilterOptions(db, "US", DEFAULT_SHOW_FILTERS)).services.map((x) => x.key).sort()).toEqual(["hulu", "netflix"]);
  });

  it("the content rating, offers and links are the country's", async () => {
    const us = await getShowDetail(db, 101, T, "US", { fetchIfMissing: false });
    const ca = await getShowDetail(db, 101, T, "CA", { fetchIfMissing: false });
    expect(us).toMatchObject({ contentRating: "TV-MA", isAvailable: true });
    expect(ca).toMatchObject({ contentRating: "18+", isAvailable: true });
    expect(us!.where[0].services[0].url).toContain("locale=US");
    expect(ca!.where[0].services[0]).toMatchObject({ key: "crave", url: "https://www.themoviedb.org/tv/101/watch?locale=CA" });
    expect((await getShowDetail(db, 102, T, "CA", { fetchIfMissing: false }))).toMatchObject({ isListed: false, isAvailable: false, where: [] });
    expect((await getShowsByIds(db, [101, 102], T, { country: "CA" })).map((x) => x.tmdbId)).toEqual([101]);
    expect((await getShowsByIds(db, [101, 102], T, { country: "CA", includeUnlisted: true })).map((x) => x.tmdbId)).toEqual([101, 102]);
  });
});
