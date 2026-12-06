import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { clearNotInterested, countNotInterested, getNotInterestedIds, isNotInterested, listNotInterested, NOT_INTERESTED_PAGE, notInterestedAmong, setNotInterested } from "./not-interested";
import { addDays, todayUS } from "./format";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { countMovies, getFilterOptions, getSimilarMovies, queryMovies } from "./movies-query";
import { getKnownMovies } from "./search-db";
import { DEFAULT_SHOW_FILTERS, type ShowFilters } from "./show-filters";
import { countShows, getShowFilterOptions, getSimilarShows, queryShows } from "./shows-query";
import { removeTitle, setRating, setStatus } from "./titles";

const db = drizzle("memory://", { schema: s });
const mf = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], ...T, ...o });
const sf = (o: Partial<ShowFilters> = {}): ShowFilters => ({ ...DEFAULT_SHOW_FILTERS, languages: [], ...T, ...o });
const T = { minCritics: 0, minAudience: 0, minVotes: 0 };
const noFetch = vi.fn(async () => {});

const movieIds = async (userId?: string, o: Partial<MovieFilters> = {}, scope: "home" | "theaters" = "home") => (await queryMovies(db, mf(o), { country: "US", limit: 100, scope, userId })).items.map((m) => m.tmdbId).sort((a, b) => a - b);
const showIds = async (userId?: string, scope: "now" | "soon" = "now") => (await queryShows(db, sf(), scope, 1, { country: "US", limit: 100, userId })).items.map((m) => m.tmdbId).sort((a, b) => a - b);

async function movie(id: number, o: { genres?: number[]; lang?: string; theatrical?: boolean; soon?: boolean; adult?: boolean } = {}) {
  await db.insert(s.movies).values({
    tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, homeReleaseDate: "2026-03-01", firstUsReleaseDate: "2026-01-01", isListed: !o.adult, isAvailable: true,
    originalLanguage: o.lang ?? "en", inTheaters: o.theatrical ?? false, adult: o.adult ?? false,
    usTheatricalDate: o.theatrical ? "2026-03-01" : null,
  });
  for (const g of o.genres ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
  await db.insert(s.availability).values({ movieId: id, providerId: 1, type: "flatrate" });
}
async function show(id: number, o: { genres?: number[]; soon?: boolean } = {}) {
  await db.insert(s.shows).values({
    tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, originalLanguage: "en", tmdbPopularity: 1, isListed: true, isAvailable: !o.soon, status: "Returning Series",
    firstAirDate: "2020-01-01", numberOfSeasons: 2, latestSeasonNumber: 1, latestSeasonAirDate: "2025-01-01",
    ...(o.soon ? { nextSeasonNumber: 3, nextSeasonAirDate: addDays(todayUS(), 30) } : {}),
  });
  for (const g of o.genres ?? []) await db.insert(s.showGenres).values({ showId: id, genreId: g });
  if (!o.soon) await db.insert(s.showAvailability).values({ showId: id, providerId: 1, type: "flatrate" });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }, { id: 2, name: "Comedy" }]);
  await db.insert(s.tvGenres).values([{ id: 18, name: "Drama" }]).onConflictDoNothing();
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix" }]);
  await db.insert(s.providers).values([{ id: 1, name: "Netflix", serviceKey: "netflix" }]);
  await movie(1, { genres: [1] });
  await movie(2, { genres: [1] });
  await movie(3, { genres: [2], lang: "fr" });
  await movie(4, { genres: [1], theatrical: true });
  await movie(5, { genres: [1], theatrical: true });
  await movie(99, { adult: true });
  await show(1, { genres: [18] });
  await show(2, { genres: [18] });
  await show(3, { genres: [18], soon: true });
  await show(4, { genres: [18], soon: true });
});

beforeEach(async () => {
  await db.delete(s.userNotInterested);
  await db.delete(s.userTitles);
  await db.delete(s.writeLimits);
  await db.delete(s.user);
  for (const id of ["a", "b"]) await db.insert(s.user).values({ id, name: id, email: `${id}@example.com` });
  noFetch.mockClear();
});

describe("mark and undo", () => {
  it("marks a movie or a show, idempotently, and undo removes it", async () => {
    expect(await setNotInterested(db, "a", { tmdbId: 1 })).toEqual({ removedFromWant: false });
    await setNotInterested(db, "a", { tmdbId: 1 });
    await setNotInterested(db, "a", { tmdbId: 1, mediaType: "tv" });
    expect(await countNotInterested(db, "a")).toBe(2);
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(true);
    expect(await isNotInterested(db, "a", "tv", 1)).toBe(true);
    expect(await isNotInterested(db, "a", "movie", 2)).toBe(false);
    await clearNotInterested(db, "a", { tmdbId: 1 });
    await clearNotInterested(db, "a", { tmdbId: 1 });
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(false);
    expect(await isNotInterested(db, "a", "tv", 1)).toBe(true);
  });

  it("is per user: one user's mark never touches another's", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    expect(await countNotInterested(db, "b")).toBe(0);
    await clearNotInterested(db, "b", { tmdbId: 1 });
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(true);
    // a smuggled userId in the input is ignored (zod strips it; the id comes from the caller)
    await setNotInterested(db, "a", { tmdbId: 2, userId: "b" });
    expect(await isNotInterested(db, "b", "movie", 2)).toBe(false);
    expect(await isNotInterested(db, "a", "movie", 2)).toBe(true);
  });

  it("validates: bad ids and media types are refused, unknown and adult titles too", async () => {
    for (const bad of [{ tmdbId: 0 }, { tmdbId: -3 }, { tmdbId: 1.5 }, { tmdbId: "1" }, { tmdbId: 1, mediaType: "book" }, {}, null, "x"]) {
      await expect(setNotInterested(db, "a", bad), JSON.stringify(bad)).rejects.toThrow();
    }
    await expect(setNotInterested(db, "a", { tmdbId: 12345 })).rejects.toThrow("Movie not found");
    await expect(setNotInterested(db, "a", { tmdbId: 12345, mediaType: "tv" })).rejects.toThrow("Show not found");
    await expect(setNotInterested(db, "a", { tmdbId: 99 })).rejects.toThrow("Movie not found");
    expect(await countNotInterested(db, "a")).toBe(0);
  });

  it("notInterestedAmong / getNotInterestedIds only report the user's own, of that media type", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    await setNotInterested(db, "a", { tmdbId: 2, mediaType: "tv" });
    await setNotInterested(db, "b", { tmdbId: 3 });
    expect(await notInterestedAmong(db, "a", "movie", [1, 2, 3])).toEqual([1]);
    expect(await notInterestedAmong(db, "a", "tv", [1, 2, 3])).toEqual([2]);
    expect(await notInterestedAmong(db, "a", "movie", [])).toEqual([]);
    expect([...(await getNotInterestedIds(db, "a", "movie"))]).toEqual([1]);
    expect([...(await getNotInterestedIds(db, "b", "movie"))]).toEqual([3]);
  });

  it("notInterestedAmong looks every id up (a long shelf page is more than one batch of 200)", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    await setNotInterested(db, "a", { tmdbId: 2 });
    const ids = [1, ...Array.from({ length: 449 }, (_, i) => 1000 + i), 2];
    expect((await notInterestedAmong(db, "a", "movie", ids)).sort()).toEqual([1, 2]);
  });
});

describe("shelf interaction", () => {
  const row = async (u: string, id: number) => (await db.select().from(s.userTitles).where(and(eq(s.userTitles.userId, u), eq(s.userTitles.tmdbId, id))))[0];

  it("a title on Want to watch leaves that shelf (and the answer says so, for Undo)", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    expect(await setNotInterested(db, "a", { tmdbId: 1 })).toEqual({ removedFromWant: true });
    expect(await row("a", 1)).toBeUndefined();
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(true);
  });

  it("a title on Watching / Watched stays put, and so does a Want to watch entry with a rating", async () => {
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch);
    expect(await setNotInterested(db, "a", { tmdbId: 1 })).toEqual({ removedFromWant: false });
    expect((await row("a", 1)).status).toBe("watched");
    await setStatus(db, "a", { tmdbId: 2, status: "want_to_watch" }, noFetch);
    await setRating(db, "a", { tmdbId: 2, rating: 12 }, noFetch);
    expect(await setNotInterested(db, "a", { tmdbId: 2 })).toEqual({ removedFromWant: false });
    expect(await row("a", 2)).toMatchObject({ status: "want_to_watch", rating: 12 });
  });

  it("another user's shelf is never touched", async () => {
    await setStatus(db, "b", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    await setNotInterested(db, "a", { tmdbId: 1 });
    expect((await row("b", 1)).status).toBe("want_to_watch");
  });

  it("putting a title on Want to watch clears Not interested; other shelves and removing don't", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    await setStatus(db, "a", { tmdbId: 1, status: "watched" }, noFetch);
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(true);
    await setStatus(db, "a", { tmdbId: 1, status: "want_to_watch" }, noFetch);
    expect(await isNotInterested(db, "a", "movie", 1)).toBe(false);
    await setNotInterested(db, "a", { tmdbId: 2 });
    await removeTitle(db, "a", { tmdbId: 2 });
    expect(await isNotInterested(db, "a", "movie", 2)).toBe(true);
  });

  it("Not interested is not a shelf: no row in user_titles, nothing counted as Watched or Want", async () => {
    await setNotInterested(db, "a", { tmdbId: 3 });
    expect(await db.select().from(s.userTitles)).toHaveLength(0);
  });
});

describe("left out of discovery (signed in only)", () => {
  it("At Home: the list, the count and the filter-option counts drop the user's titles; nobody else's lists change", async () => {
    expect(await movieIds()).toEqual([1, 2, 3, 4, 5]);
    await setNotInterested(db, "a", { tmdbId: 1 });
    await setNotInterested(db, "b", { tmdbId: 2 });
    expect(await movieIds("a")).toEqual([2, 3, 4, 5]);
    expect(await movieIds("b")).toEqual([1, 3, 4, 5]);
    expect(await movieIds()).toEqual([1, 2, 3, 4, 5]); // signed out: unchanged
    expect(await countMovies(db, mf(), "US", "home")).toBe(5);
    expect(await countMovies(db, mf(), "US", "home", "a")).toBe(4);
    // filters still work next to it
    expect(await movieIds("a", { genres: [1] })).toEqual([2, 4, 5]);
    expect(await countMovies(db, mf({ genres: [1] }), "US", "home", "a")).toBe(3);
    const opts = await getFilterOptions(db, "US", mf(), "home", "a");
    const anon = await getFilterOptions(db, "US", mf(), "home");
    expect(anon.genres.find((g) => g.name === "Horror")?.movieCount).toBe(4); // 1, 2, 4, 5
    expect(opts.genres.find((g) => g.name === "Horror")?.movieCount).toBe(3); // 2, 4, 5
    expect(opts.languages.find((l) => l.code === "en")?.count).toBe(3); // 2, 4, 5
    expect(opts.services.find((x) => x.key === "netflix")?.matchCount).toBe(4); // 2, 3, 4, 5
    expect(anon.services.find((x) => x.key === "netflix")?.matchCount).toBe(5);
  });

  it("In Theaters: its list, count and options leave them out too", async () => {
    await setNotInterested(db, "a", { tmdbId: 4 });
    expect(await movieIds("a", {}, "theaters")).toEqual([5]);
    expect(await movieIds(undefined, {}, "theaters")).toEqual([4, 5]);
    expect(await countMovies(db, mf(), "US", "theaters", "a")).toBe(1);
    const opts = await getFilterOptions(db, "US", mf(), "theaters", "a");
    expect(opts.genres.find((g) => g.name === "Horror")?.movieCount).toBe(1);
  });

  it("a Not interested show of the other media type with the same id changes nothing", async () => {
    await setNotInterested(db, "a", { tmdbId: 1, mediaType: "tv" });
    expect(await movieIds("a")).toEqual([1, 2, 3, 4, 5]);
    expect(await showIds("a")).toEqual([2]);
  });

  it("TV Now and Coming soon: lists, counts and option counts", async () => {
    expect(await showIds()).toEqual([1, 2]);
    expect(await showIds(undefined, "soon")).toEqual([3, 4]);
    await setNotInterested(db, "a", { tmdbId: 1, mediaType: "tv" });
    await setNotInterested(db, "a", { tmdbId: 3, mediaType: "tv" });
    expect(await showIds("a")).toEqual([2]);
    expect(await showIds("a", "soon")).toEqual([4]);
    expect(await showIds("b")).toEqual([1, 2]);
    expect(await countShows(db, sf(), "US", "now", "a")).toBe(1);
    expect(await countShows(db, sf(), "US", "now")).toBe(2);
    expect(await countShows(db, sf(), "US", "soon", "a")).toBe(1);
    expect((await getShowFilterOptions(db, "US", sf(), "now", "a")).genres.find((g) => g.name === "Drama")?.showCount).toBe(1);
    expect((await getShowFilterOptions(db, "US", sf(), "now")).genres.find((g) => g.name === "Drama")?.showCount).toBe(2);
    expect((await getShowFilterOptions(db, "US", sf(), "soon", "a")).genres.find((g) => g.name === "Drama")?.showCount).toBe(1);
  });

  it("More like this (movies and shows) leaves them out, TMDB's picks included", async () => {
    const me = { tmdbId: 1, originalLanguage: "en", genreIds: [1] };
    const rel = { recommended: [2, 4], similar: [] };
    expect((await getSimilarMovies(db, me, rel, T, "US", 8)).map((m) => m.tmdbId).sort()).toEqual([2, 4, 5]);
    await setNotInterested(db, "a", { tmdbId: 2 });
    expect((await getSimilarMovies(db, me, rel, T, "US", 8, "a")).map((m) => m.tmdbId).sort()).toEqual([4, 5]);
    expect((await getSimilarMovies(db, me, rel, T, "US", 8, "b")).map((m) => m.tmdbId).sort()).toEqual([2, 4, 5]);
    await setNotInterested(db, "a", { tmdbId: 2, mediaType: "tv" });
    expect((await getSimilarShows(db, 1, T, "US", 8)).map((m) => m.tmdbId)).toEqual([2]);
    expect(await getSimilarShows(db, 1, T, "US", 8, "a")).toEqual([]);
  });

  it("search is untouched: the title is still found, ready to carry the marker", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 });
    expect((await getKnownMovies(db, [1, 2], T, "US")).has(1)).toBe(true);
    expect(await notInterestedAmong(db, "a", "movie", [1, 2])).toEqual([1]);
  });
});

describe("view all", () => {
  it("lists the user's titles newest first with title, year and link; Undo takes one out", async () => {
    await setNotInterested(db, "a", { tmdbId: 1 }, new Date("2026-01-01T00:00:00Z"));
    await setNotInterested(db, "a", { tmdbId: 2, mediaType: "tv" }, new Date("2026-01-03T00:00:00Z"));
    await setNotInterested(db, "a", { tmdbId: 3 }, new Date("2026-01-02T00:00:00Z"));
    await setNotInterested(db, "b", { tmdbId: 4 });
    const r = await listNotInterested(db, "a");
    expect(r.total).toBe(3);
    expect(r.hasMore).toBe(false);
    expect(r.items.map((i) => `${i.mediaType}:${i.tmdbId}`)).toEqual(["tv:2", "movie:3", "movie:1"]);
    expect(r.items[0]).toMatchObject({ title: "Show 2", year: 2020, href: "/tv/2" });
    expect(r.items[2]).toMatchObject({ title: "Movie 1", year: 2026, href: "/movie/1" });
    await clearNotInterested(db, "a", { tmdbId: 3 });
    expect((await listNotInterested(db, "a")).items.map((i) => i.tmdbId)).toEqual([2, 1]);
    expect((await listNotInterested(db, "b")).items.map((i) => i.tmdbId)).toEqual([4]);
    expect(await listNotInterested(db, "nobody")).toEqual({ items: [], hasMore: false, total: 0 });
  });

  it("pages", async () => {
    const t0 = Date.parse("2026-01-01T00:00:00Z");
    const rows = Array.from({ length: NOT_INTERESTED_PAGE + 2 }, (_, i) => ({ userId: "a", mediaType: "movie" as const, tmdbId: 1, createdAt: new Date(t0 + i) }));
    // reuse movie 1..5 plus fake ids that have no movie row (skipped in the page, but counted)
    await db.insert(s.userNotInterested).values(rows.map((r, i) => ({ ...r, tmdbId: 1000 + i })));
    const p1 = await listNotInterested(db, "a", 1);
    expect(p1.hasMore).toBe(true);
    expect(p1.total).toBe(NOT_INTERESTED_PAGE + 2);
    expect((await listNotInterested(db, "a", 2)).hasMore).toBe(false);
  });
});
