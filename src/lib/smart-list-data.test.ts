import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import type { SavedView } from "./saved-views";
import { isNewArrival, sinceDay } from "./smart-list";
import { parseFilters } from "./movie-filters";
import { parseShowFilters } from "./show-filters";
import { queryMovies } from "./movies-query";
import { queryShows } from "./shows-query";
import { cachedViewStat, clearSmartListCaches, loadSummaryNames, viewPreview, viewStat, viewStats, viewTitleIds } from "./smart-list-data";

const db = drizzle("memory://", { schema: s });

const view = (scope: SavedView["scope"], params: Record<string, string>, seenAt = "2026-11-20T15:00:00Z", name = "L"): SavedView => ({ id: crypto.randomUUID(), scope, name, params: { lang: "all", critics: "0", audience: "0", votes: "0", ...params }, pinned: false, seenAt });

async function movie(id: number, o: { home: string | null; theatrical?: string | null; listed?: boolean; genres?: number[]; providers?: number[]; runtime?: number; theaters?: boolean; rt?: number; firstSeen?: string; theatersSince?: string }) {
  await db.insert(s.movies).values({
    tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, homeReleaseDate: o.home, usTheatricalDate: o.theatrical ?? null, firstUsReleaseDate: o.home ?? "2026-01-01", isListed: o.listed ?? true, isAvailable: true,
    inTheaters: o.theaters ?? false, firstSeenAvailable: o.firstSeen ?? null, inTheatersSince: o.theatersSince ?? null, originalLanguage: "en", tmdbPopularity: 1, runtime: o.runtime ?? 90, posterPath: `/p${id}.jpg`,
  });
  for (const g of o.genres ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
  for (const p of o.providers ?? [8]) await db.insert(s.availability).values({ movieId: id, providerId: p, type: "flatrate" });
  if (o.rt !== undefined) await db.insert(s.ratings).values({ movieId: id, rtCritic: o.rt, rtCriticCount: 100 });
}

async function show(id: number, latest: string, g: number, p = 8, firstSeen?: string) {
  await db.insert(s.shows).values({ tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, originalLanguage: "en", tmdbPopularity: 1, isListed: true, isAvailable: true, status: "Returning Series", firstAirDate: "2020-01-01", numberOfSeasons: 2, latestSeasonNumber: 2, latestSeasonAirDate: latest, firstSeenAvailable: firstSeen ?? null, posterPath: `/s${id}.jpg` });
  await db.insert(s.showGenres).values({ showId: id, genreId: g });
  await db.insert(s.showAvailability).values({ showId: id, providerId: p, type: "flatrate" });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix", sortOrder: 1 }, { key: "hulu", name: "Hulu", sortOrder: 2 }]);
  await db.insert(s.providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 15, name: "Hulu", serviceKey: "hulu" }]);
  await db.insert(s.genres).values([{ id: 27, name: "Horror" }, { id: 35, name: "Comedy" }]).onConflictDoNothing();
  await db.insert(s.tvGenres).values([{ id: 18, name: "Drama" }, { id: 35, name: "Comedy" }]).onConflictDoNothing();
  // Horror on Netflix: 1 (before the last look), 2 (the day of it), 3 and 4 (after it); 5 horror on Hulu; 6 comedy on Netflix; 7 unlisted
  await movie(1, { home: "2026-11-10", genres: [27], rt: 90 });
  await movie(2, { home: "2026-11-20", genres: [27], rt: 85 });
  await movie(3, { home: "2026-11-21", genres: [27], rt: 70 });
  await movie(4, { home: "2026-11-25", genres: [27], rt: 95, runtime: 80 });
  await movie(5, { home: "2026-11-26", genres: [27], providers: [15], rt: 60 });
  await movie(6, { home: "2026-11-27", genres: [35] });
  await movie(7, { home: "2026-11-28", genres: [27], listed: false });
  // Theaters: 8 (opened before), 9 (opened after)
  await movie(8, { home: null, theatrical: "2026-11-01", theaters: true });
  await movie(9, { home: null, theatrical: "2026-11-22", theaters: true });
  // TV: show 100 (latest season before), 101 (after), 102 (after, comedy)
  await show(100, "2026-11-05", 18);
  await show(101, "2026-11-23", 18);
  await show(102, "2026-11-24", 35);
  await db.insert(s.user).values({ id: "u", name: "u", email: "u@x.example" });
});

describe("viewStat: how many match and how many are new", () => {
  it("movies at home: new = arrived strictly after the day of the last look", async () => {
    // Horror on Netflix: 1, 2, 3, 4 (7 is unlisted, 5 is Hulu). Last look Nov 20: 3 and 4 are new, 2 (same day) is not.
    expect(await viewStat(db, "u", view("home", { genres: "27", services: "netflix" }), "")).toEqual({ n: 4, fresh: 2 });
    expect(await viewStat(db, "u", view("home", { genres: "27" }), "")).toEqual({ n: 5, fresh: 3 });
  });
  it("services=mine follows my saved services; none saved = any service", async () => {
    const v = view("home", { genres: "27", services: "mine" });
    expect(await viewStat(db, "u", v, "hulu")).toEqual({ n: 1, fresh: 1 });
    expect(await viewStat(db, "u", v, "netflix")).toEqual({ n: 4, fresh: 2 });
    expect(await viewStat(db, "u", v, "")).toEqual({ n: 5, fresh: 3 });
  });
  it("other filters apply (score, length) and the same counts come from the page's own query", async () => {
    expect(await viewStat(db, "u", view("home", { genres: "27", rt: "90" }), "")).toEqual({ n: 2, fresh: 1 });
    expect(await viewStat(db, "u", view("home", { genres: "27", len: "85" }), "")).toEqual({ n: 1, fresh: 1 });
  });
  it("a later last look means fewer new; a look today means none", async () => {
    expect((await viewStat(db, "u", view("home", { genres: "27" }, "2026-11-24T15:00:00Z"), "")).fresh).toBe(2);
    expect((await viewStat(db, "u", view("home", { genres: "27" }, "2026-12-30T15:00:00Z"), "")).fresh).toBe(0);
  });
  it("Theaters: by the theatrical date", async () => {
    expect(await viewStat(db, "u", view("theaters", {}), "")).toEqual({ n: 2, fresh: 1 });
  });
  it("TV: a season that premiered after the last look is new", async () => {
    expect(await viewStat(db, "u", view("tv", { genres: "18" }), "")).toEqual({ n: 2, fresh: 1 });
    expect(await viewStat(db, "u", view("tv", { services: "netflix" }), "")).toEqual({ n: 3, fresh: 2 });
  });
  it("Coming soon lists have no 'new'", async () => {
    expect((await viewStat(db, "u", view("home", { when: "soon" }), "")).fresh).toBeNull();
    expect((await viewStat(db, "u", view("tv", { when: "soon" }), "")).fresh).toBeNull();
  });
  it("my 'Not interested' titles are left out of both numbers", async () => {
    await db.insert(s.userNotInterested).values({ userId: "u", mediaType: "movie", tmdbId: 3 });
    expect(await viewStat(db, "u", view("home", { genres: "27", services: "netflix" }), "")).toEqual({ n: 3, fresh: 1 });
    await db.delete(s.userNotInterested);
  });
});

describe("'new' = the later of the release date and the day we first saw it there", () => {
  const seen = "2026-11-20T15:00:00Z";
  beforeAll(async () => {
    // "New" is the later of the release date and the day we first saw it there (genre 99 / TV genre 99 keep these apart from the rest):
    await db.insert(s.genres).values({ id: 99, name: "Test" }).onConflictDoNothing();
    await db.insert(s.tvGenres).values({ id: 99, name: "Test" }).onConflictDoNothing();
    await movie(20, { home: "2020-03-01", genres: [99], firstSeen: "2026-11-22" }); // an old release that landed on a service after the last look: new
    await movie(21, { home: "2020-03-01", genres: [99], firstSeen: "2026-11-19" }); // landed before the look: not new
    await movie(22, { home: "2026-11-22", genres: [99] }); // no first sighting recorded: the home date decides (after: new)
    await movie(23, { home: "2026-11-20", genres: [99], firstSeen: "2026-11-20" }); // the day of the look: not new
    await movie(24, { home: "2026-11-18", genres: [99], firstSeen: "2026-11-21" }); // out before the look, first seen the day after: new
    await movie(25, { home: null, theatrical: "2026-10-01", theaters: true, genres: [99], theatersSince: "2026-11-22" }); // back in theaters after the look: new
    await movie(26, { home: null, theatrical: "2026-11-21", theaters: true, genres: [99] }); // opened after the look, no flag date: new
    await movie(27, { home: null, theatrical: "2026-11-20", theaters: true, genres: [99], theatersSince: "2026-11-20" }); // the day of the look: not new
    await show(103, "2020-01-01", 99, 8, "2026-11-23"); // an old season that landed after the look: new
    await show(104, "2026-11-23", 99); // a season that premiered after the look, no first sighting: new
    await show(105, "2026-11-19", 99, 8, "2026-11-19"); // before the look: not new
  });
  afterAll(async () => {
    await db.delete(s.movies).where(inArray(s.movies.tmdbId, [20, 21, 22, 23, 24, 25, 26, 27]));
    await db.delete(s.shows).where(inArray(s.shows.tmdbId, [103, 104, 105]));
  });
  it("At Home: an old release that lands on a service after the look is new; one that landed before it, or on the day of it, is not", async () => {
    // 20 (landed 22nd) new, 21 (19th) not, 22 (home date 22nd) new, 23 (the 20th) not, 24 (first seen 21st, out the 18th) new
    expect(await viewStat(db, "u", view("home", { genres: "99" }, seen), "")).toEqual({ n: 8, fresh: 3 }); // (25–27 are also at home, with no home date: never new there)
    expect((await viewStat(db, "u", view("home", { genres: "99" }, "2026-11-22T15:00:00Z"), "")).fresh).toBe(0); // a look on the 22nd: nothing arrives after it
    expect((await viewStat(db, "u", view("home", { genres: "99" }, "2026-11-21T15:00:00Z"), "")).fresh).toBe(2); // 20 and 22
  });
  it("Theaters: back in theaters after the look, or opened after it, is new; the day of the look is not", async () => {
    expect(await viewStat(db, "u", view("theaters", { genres: "99" }, seen), "")).toEqual({ n: 3, fresh: 2 });
  });
  it("TV: a show that landed after the look is new even when its season is old", async () => {
    expect(await viewStat(db, "u", view("tv", { genres: "99" }, seen), "")).toEqual({ n: 3, fresh: 2 });
  });
  it("the cards flag exactly the titles the number counts (same rule on both sides)", async () => {
    for (const [scope, since] of [["home", seen], ["theaters", seen], ["home", "2026-11-21T15:00:00Z"]] as const) {
      const v = view(scope, { genres: "99" }, since);
      const f = parseFilters(v.params, scope);
      const page = await queryMovies(db, f, { scope });
      const day = sinceDay(since);
      const flagged = page.items.filter((m) => isNewArrival(scope === "theaters" ? m.theatersArrival : m.homeArrival, day)).length;
      expect(flagged).toBe((await viewStat(db, "u", v, "")).fresh);
    }
    const tv = view("tv", { genres: "99" }, seen);
    const shows = await queryShows(db, parseShowFilters(tv.params), "now", 1);
    expect(shows.items.filter((x) => isNewArrival(x.arrival, sinceDay(seen))).length).toBe((await viewStat(db, "u", tv, "")).fresh);
  });
});

describe("what a list costs is paid once (kept for a few minutes)", () => {
  it("the same list is counted once, however many times it is asked for; a changed look or filter counts again", async () => {
    clearSmartListCaches();
    const v = view("home", { genres: "27" });
    const first = await cachedViewStat(db, "u", v, "");
    // the data changes underneath: a cached answer stays (for its TTL)…
    await movie(900, { home: "2026-11-30", genres: [27], rt: 50 });
    expect(await cachedViewStat(db, "u", v, "")).toEqual(first);
    // …but another look time, other filters, or another user is another list
    expect((await cachedViewStat(db, "u", { ...v, seenAt: "2026-11-29T15:00:00Z" }, "")).fresh).toBe(1);
    expect((await cachedViewStat(db, "u", { ...v, params: { ...v.params, genres: "27", rt: "80" } }, "")).n).toBeLessThan(first.n + 1);
    expect(await cachedViewStat(db, "u", { ...v }, "")).toEqual(first);
    await db.delete(s.movieGenres).where(eq(s.movieGenres.movieId, 900));
    await db.delete(s.movies).where(eq(s.movies.tmdbId, 900));
    clearSmartListCaches();
  });
  it("'My services' lists are kept apart by what my services are now", async () => {
    clearSmartListCaches();
    const v = view("home", { genres: "27", services: "mine" });
    expect((await cachedViewStat(db, "u", v, "hulu")).n).toBe(1);
    expect((await cachedViewStat(db, "u", v, "netflix")).n).toBe(4);
    clearSmartListCaches();
  });
  it("the Library preview shares the counts and caches the covers", async () => {
    clearSmartListCaches();
    const v = view("home", { genres: "27" });
    const a = await viewPreview(db, "u", v, "");
    const b = await viewPreview(db, "u", v, "");
    expect(b).toEqual(a);
    expect(a.posters).toHaveLength(4);
    clearSmartListCaches();
  });
});

describe("viewStats / viewPreview / viewTitleIds", () => {
  it("stats for several lists at once, keyed by id (a failing list is just missing)", async () => {
    const a = view("home", { genres: "27" });
    const b = view("tv", { genres: "18" });
    const out = await viewStats(db, "u", [a, b], "", 1);
    expect(out[a.id]).toEqual({ n: 5, fresh: 3 });
    expect(out[b.id]).toEqual({ n: 2, fresh: 1 });
  });
  it("preview: the counts and the first four posters in the list's order", async () => {
    const p = await viewPreview(db, "u", view("home", { genres: "27" }), "");
    expect(p.n).toBe(5);
    expect(p.posters).toEqual(["/p5.jpg", "/p4.jpg", "/p3.jpg", "/p2.jpg"]); // newest home date first
    const t = await viewPreview(db, "u", view("tv", {}), "");
    expect(t.posters.slice(0, 2)).toEqual(["/s102.jpg", "/s101.jpg"]);
  });
  it("title ids for 'Make a list from these…': in order, capped, with the media type", async () => {
    expect(await viewTitleIds(db, "u", view("home", { genres: "27", services: "netflix" }), "")).toEqual({ mediaType: "movie", ids: [4, 3, 2, 1] });
    expect(await viewTitleIds(db, "u", view("home", { genres: "27" }), "", 2)).toEqual({ mediaType: "movie", ids: [5, 4] });
    expect(await viewTitleIds(db, "u", view("tv", { genres: "18" }), "")).toEqual({ mediaType: "tv", ids: [101, 100] });
  });
  it("names for the summaries", async () => {
    const n = await loadSummaryNames(db);
    expect(n.movie.genreName(27)).toBe("Horror");
    expect(n.tv.genreName(18)).toBe("Drama");
    expect(n.movie.serviceName("netflix")).toBe("Netflix");
    expect(n.movie.genreName(18)).toBeUndefined();
  });
});
