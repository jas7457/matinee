import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
const related = vi.hoisted(() => ({ ids: [] as number[], byId: {} as Record<number, number[]> }));
vi.mock("./tmdb-similar", () => ({ getTmdbRelatedIds: async (id: number) => ({ recommended: related.byId[id] ?? related.ids, similar: [] }) }));

import { friendLine, getFriendsPicks, getSeeds, inOrder, loadSections, tmdbTrendingIds } from "./home-sections-data";
import { MIN_TITLES, SECTION_KEYS } from "./home-sections";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { DEFAULT_SHOW_FILTERS, type ShowFilters } from "./show-filters";
import { queryMovies } from "./movies-query";

const db = drizzle("memory://", { schema: s });
const mf = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], ...o });
const sf = (o: Partial<ShowFilters> = {}): ShowFilters => ({ ...DEFAULT_SHOW_FILTERS, languages: [], ...o });
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const ids = (secs: { items: { id: number }[] }) => secs.items.map((i) => i.id);
const sec = (all: Awaited<ReturnType<typeof loadSections>>, key: string) => all.find((x) => x.key === key);

/** Movies 1..8 (popularity 80 → 10), on Netflix except 8 (Hulu); 6 is French; 9 is a horror on Netflix. */
async function movie(id: number, o: { pop?: number; lang?: string; provider?: number; genre?: number; theaters?: boolean; listed?: boolean } = {}) {
  await db.insert(s.movies).values({
    tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, homeReleaseDate: "2026-03-01", firstUsReleaseDate: "2026-01-01", isListed: o.listed ?? true, isAvailable: true,
    originalLanguage: o.lang ?? "en", tmdbPopularity: o.pop ?? 100 - id * 10, inTheaters: o.theaters ?? false, usTheatricalDate: o.theaters ? "2026-03-01" : null,
  });
  await db.insert(s.movieGenres).values({ movieId: id, genreId: o.genre ?? 1 });
  await db.insert(s.availability).values({ movieId: id, providerId: o.provider ?? 1, type: "flatrate" });
}
async function show(id: number, pop: number) {
  await db.insert(s.shows).values({
    tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, originalLanguage: "en", tmdbPopularity: pop, isListed: true, isAvailable: true, status: "Returning Series",
    firstAirDate: "2020-01-01", numberOfSeasons: 2, latestSeasonNumber: 1, latestSeasonAirDate: "2025-01-01",
  });
  await db.insert(s.showGenres).values({ showId: id, genreId: 18 });
  await db.insert(s.showAvailability).values({ showId: id, providerId: 1, type: "flatrate" });
}
const shelf = (userId: string, tmdbId: number, status: "watching" | "watched" | "want_to_watch" | "stopped", o: { rating?: number; days?: number; media?: "movie" | "tv" } = {}) =>
  db.insert(s.userTitles).values({ userId, tmdbId, mediaType: o.media ?? "movie", status, rating: o.rating ?? null, ratedAt: o.rating ? ago(o.days ?? 1) : null, statusChangedAt: ago(o.days ?? 1) });
const friends = (a: string, b: string) => db.insert(s.friendships).values({ requesterId: a, addresseeId: b, status: "accepted" });

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }, { id: 2, name: "Comedy" }]);
  await db.insert(s.tvGenres).values([{ id: 18, name: "Drama" }]).onConflictDoNothing();
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix" }, { key: "hulu", name: "Hulu" }]);
  await db.insert(s.providers).values([{ id: 1, name: "Netflix", serviceKey: "netflix" }, { id: 2, name: "Hulu", serviceKey: "hulu" }]);
  for (let i = 1; i <= 7; i++) await movie(i, i === 6 ? { lang: "fr" } : {});
  await movie(8, { provider: 2 });
  await movie(9, { genre: 2, pop: 5 });
  await movie(20, { theaters: true, pop: 25 });
  await movie(21, { theaters: true, pop: 20 });
  await movie(22, { theaters: true, pop: 15 });
  await movie(23, { listed: false });
  for (let i = 1; i <= 4; i++) await show(i, 50 - i);
});

beforeEach(async () => {
  for (const t of [s.userNotInterested, s.userTitles, s.userMutes, s.friendships, s.userSettings, s.user]) await db.delete(t);
  for (const id of ["a", "b", "c", "d", "e"]) await db.insert(s.user).values({ id, name: `${id.toUpperCase()} Person`, email: `${id}@example.com` });
  for (const id of ["a", "b", "c", "d", "e"]) await db.insert(s.userSettings).values({ userId: id, handle: `u_${id}${id}${id}`, shelvesVisibility: id === "c" ? "private" : "friends" });
  related.ids = [];
  related.byId = {};
  process.env.TMDB_READ_TOKEN = "t";
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => ({ results: (String(url).includes("/trending/tv") ? [4, 3, 2, 1] : [5, 23, 2, 8, 1, 3, 99]).map((id) => ({ id })) }) }));
});
afterEach(() => vi.unstubAllGlobals());

const home = (o: Partial<MovieFilters> = {}) => ({ scope: "home" as const, filters: mf(o) });

describe("Popular", () => {
  it("is the page's list, most popular first, cut to the limit", async () => {
    const r = sec(await loadSections(db, home(), ["popular"], null), "popular")!;
    expect(ids(r).slice(0, 4)).toEqual([1, 2, 3, 4]);
    expect(r.tab).toBe("Popular right now");
    expect(ids(r)).not.toContain(23); // not listed
  });

  it("follows the page's filters: services, language, genre", async () => {
    const byService = sec(await loadSections(db, home({ services: ["hulu"] }), ["popular"], null), "popular");
    expect(byService).toBeUndefined(); // only movie 8 is on Hulu: fewer than three, so the tab is dropped
    const netflix = sec(await loadSections(db, home({ services: ["netflix"] }), ["popular"], null), "popular")!;
    expect(netflix.tab).toBe("Popular on your services");
    expect(ids(netflix)).not.toContain(8);
    const en = sec(await loadSections(db, home({ languages: ["en"] }), ["popular"], null), "popular")!;
    expect(ids(en)).not.toContain(6);
    const comedy = sec(await loadSections(db, home({ genres: [2] }), ["popular"], null), "popular");
    expect(comedy).toBeUndefined();
  });

  it("In theaters: only what is playing, with the theatrical label under the poster", async () => {
    const r = sec(await loadSections(db, { scope: "theaters", filters: mf() }, ["popular"], null), "popular")!;
    expect(ids(r)).toEqual([20, 21, 22]);
    expect(r.tab).toBe("Popular in theaters");
    expect(r.items[0].logo).toBeNull();
  });

  it("TV: shows, most popular first", async () => {
    const r = sec(await loadSections(db, { scope: "tv", filters: sf() }, ["popular"], null), "popular")!;
    expect(r.items.map((i) => [i.media, i.id])).toEqual([["tv", 1], ["tv", 2], ["tv", 3], ["tv", 4]]);
  });
});

describe("Trending", () => {
  it("TMDB's trending ids ∩ the page's list, in trending order, ranked; unlisted and unknown ids are skipped", async () => {
    const r = sec(await loadSections(db, home(), ["trending"], null), "trending")!;
    expect(ids(r)).toEqual([5, 2, 8, 1, 3]);
    expect(r.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(r.tab).toBe("Trending this week");
  });

  it("follows the filters (Netflix only drops movie 8)", async () => {
    const r = sec(await loadSections(db, home({ services: ["netflix"] }), ["trending"], null), "trending")!;
    expect(ids(r)).toEqual([5, 2, 1, 3]);
  });

  it("TV uses the TV trending list", async () => {
    const r = sec(await loadSections(db, { scope: "tv", filters: sf() }, ["trending"], null), "trending")!;
    expect(r.items.map((i) => i.id)).toEqual([4, 3, 2, 1]);
  });

  it("TMDB failing drops only this section; the others still render", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    const all = await loadSections(db, home(), ["trending", "popular"], null);
    expect(all.map((x) => x.key)).toEqual(["popular"]);
    expect(await tmdbTrendingIds("movie")).toEqual([]);
  });
});

describe("Not interested", () => {
  it("signed in: marked titles are left out of every section (trending, popular, because, friends)", async () => {
    for (const id of [1, 2, 5]) await db.insert(s.userNotInterested).values({ userId: "a", mediaType: "movie", tmdbId: id });
    await shelf("a", 3, "watched", { rating: 20 });
    related.ids = [1, 2, 4, 5, 7, 8];
    await friends("a", "b");
    for (const id of [1, 2, 4, 5, 7]) await shelf("b", id, "watched");
    const all = await loadSections(db, home(), [...SECTION_KEYS], "a");
    for (const key of ["trending", "popular", "because", "friends"]) for (const marked of [1, 2, 5]) expect(ids(sec(all, key) ?? { items: [] })).not.toContain(marked);
    expect(sec(all, "popular")!.items.length).toBeGreaterThan(0);
    // signed out sees them
    const out = await loadSections(db, home(), ["popular"], null);
    expect(ids(sec(out, "popular")!)).toContain(1);
  });
});

describe("Because you liked", () => {
  it("seeds from the latest 4★+ rating; similar titles on the page, minus what you've watched or stopped", async () => {
    await shelf("a", 1, "watched", { rating: 16, days: 5 });
    await shelf("a", 9, "watched", { rating: 12, days: 1 }); // 3★: not a seed
    await shelf("a", 4, "watched");
    await shelf("a", 5, "watching");
    related.ids = [2, 3, 4, 5, 7];
    const r = sec(await loadSections(db, home(), ["because"], "a"), "because")!;
    expect(r.tab).toBe("Because you liked Movie 1");
    expect(ids(r)).not.toContain(4);
    expect(ids(r)).not.toContain(5);
    expect(ids(r)).not.toContain(1);
    expect(ids(r)).toEqual(expect.arrayContaining([2, 3, 7]));
    expect(await getSeeds(db, "a", "movie")).toEqual([{ tmdbId: 1, title: "Movie 1", language: "en" }]);
  });

  it("follows the page's filters (English only drops the French movie)", async () => {
    await shelf("a", 1, "watched", { rating: 20 });
    related.ids = [2, 3, 6, 7];
    const r = sec(await loadSections(db, home({ languages: ["en"] }), ["because"], "a"), "because")!;
    expect(ids(r)).not.toContain(6);
  });

  it("no 4★ rating, or nothing similar left: no section; the next seed is tried", async () => {
    expect(sec(await loadSections(db, home(), ["because"], "a"), "because")).toBeUndefined();
    await shelf("a", 9, "watched", { rating: 20, days: 1 }); // newest seed: the only comedy, nothing similar
    await shelf("a", 1, "watched", { rating: 16, days: 9 });
    related.byId = { 9: [], 1: [2, 3, 4] };
    const r = sec(await loadSections(db, home(), ["because"], "a"), "because")!;
    expect(r.tab).toBe("Because you liked Movie 1"); // seed 9 yields nothing, so the older seed answers
    expect(ids(r)).toEqual(expect.arrayContaining([2, 3, 4]));
  });

  it("signed out never gets it, even when asked for", async () => {
    expect((await loadSections(db, home(), ["because", "friends"], null)).length).toBe(0);
  });

  it("TV: seeds from a 4★ show", async () => {
    await shelf("a", 1, "watched", { rating: 18, media: "tv" });
    const r = sec(await loadSections(db, { scope: "tv", filters: sf() }, ["because"], "a"), "because")!;
    expect(r.tab).toBe("Because you liked Show 1");
    expect(r.items.every((i) => i.media === "tv" && i.id !== 1)).toBe(true);
  });
});

describe("Friends are watching", () => {
  beforeEach(async () => {
    await friends("a", "b");
    await friends("c", "a");
    await friends("a", "e");
  });

  it("friends' watching / watched / rated of the last 14 days, with a line each; most friends first", async () => {
    await friends("a", "d");
    await shelf("b", 1, "watched", { rating: 18 });
    await shelf("b", 2, "watching");
    await shelf("b", 3, "watched");
    await shelf("d", 3, "watched", { rating: 16, days: 2 }); // earlier than b, so b is named first
    await shelf("b", 4, "want_to_watch"); // not "watching"
    const picks = await getFriendsPicks(db, "a", "movie");
    expect(picks.map((p) => p.tmdbId)).toEqual(expect.arrayContaining([1, 2, 3]));
    expect(picks.map((p) => p.tmdbId)).not.toContain(4);
    expect(picks[0]).toEqual({ tmdbId: 3, line: "B + 1 friend" }); // two friends first
    expect(picks.find((p) => p.tmdbId === 1)!.line).toBe("B ★4.5");
    expect(picks.find((p) => p.tmdbId === 2)!.line).toBe("B is watching");
  });

  it("privacy: strangers, private shelves, muted friends, events older than 14 days and my own titles never show", async () => {
    await shelf("d", 1, "watched"); // not a friend
    await shelf("c", 2, "watched"); // friend, shelves private
    await shelf("e", 3, "watched");
    await db.insert(s.userMutes).values({ userId: "a", mutedUserId: "e" }); // muted
    await shelf("b", 4, "watched", { days: 20 }); // too old
    await shelf("b", 5, "watched");
    await shelf("a", 5, "watched"); // I've seen it
    await shelf("b", 7, "watched");
    expect((await getFriendsPicks(db, "a", "movie")).map((p) => p.tmdbId)).toEqual([7]);
    // and from the other side: b sees a's picks, minus what b has seen (movie 5)
    expect(await getFriendsPicks(db, "b", "movie")).toEqual([]);
  });

  it("a movie and a show with the same id are different titles", async () => {
    await shelf("b", 1, "watched", { media: "tv" });
    expect(await getFriendsPicks(db, "a", "movie")).toEqual([]);
    expect((await getFriendsPicks(db, "a", "tv")).map((p) => p.tmdbId)).toEqual([1]);
  });

  it("the section: needs three titles, goes through the page's filters, shows the friend line under the poster", async () => {
    await shelf("b", 1, "watched", { rating: 20 });
    await shelf("b", 2, "watched");
    expect(sec(await loadSections(db, home(), ["friends"], "a"), "friends")).toBeUndefined(); // two titles
    await shelf("b", 6, "watched"); // French
    await shelf("b", 3, "watching");
    const all = await loadSections(db, home({ languages: ["en"] }), ["friends"], "a");
    const r = sec(all, "friends")!;
    expect(ids(r).sort()).toEqual([1, 2, 3]);
    expect(r.items.find((i) => i.id === 1)).toMatchObject({ meta: "B ★5", logo: null });
  });

  it("line wording and first names only", () => {
    expect(friendLine(["Sarah"], { rating: 17, status: "watched" })).toBe("Sarah ★4.25");
    expect(friendLine(["Sarah"], { rating: null, status: "watched" })).toBe("Sarah watched it");
    expect(friendLine(["Sarah", "Tom", "Ana"], { rating: null, status: "watched" })).toBe("Sarah + 2 friends");
  });
});

describe("the loader", () => {
  it("asks only for what is wanted, in tab order; a section under MIN_TITLES is dropped", async () => {
    const all = await loadSections(db, home(), ["popular", "trending"], null);
    expect(all.map((x) => x.key)).toEqual(["trending", "popular"]);
    expect(MIN_TITLES).toBe(3);
    expect(await loadSections(db, home(), [], null)).toEqual([]);
  });

  it("items carry what a tile draws: poster, title, score, service logo and line", async () => {
    const r = sec(await loadSections(db, home(), ["popular"], null), "popular")!;
    expect(r.items[0]).toMatchObject({ key: "m1", media: "movie", id: 1, title: "Movie 1", meta: "Netflix", logo: { name: "Netflix" } });
  });

  it("inOrder keeps only the ids given, in their order", () => {
    expect(inOrder([{ id: 1 }, { id: 2 }, { id: 3 }], [3, 1, 9], (x) => x.id)).toEqual([{ id: 3 }, { id: 1 }]);
  });

  it("queryMovies `ids`: only those ids (an empty list matches nothing); the page's filters still apply", async () => {
    expect((await queryMovies(db, mf(), { ids: [] })).items).toEqual([]);
    expect((await queryMovies(db, mf({ languages: ["en"] }), { ids: [1, 6, 23], limit: 10 })).items.map((m) => m.tmdbId)).toEqual([1]);
  });
});
