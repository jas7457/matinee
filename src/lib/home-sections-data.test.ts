import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
const related = vi.hoisted(() => ({ ids: [] as number[], byId: {} as Record<number, number[]> }));
vi.mock("./tmdb-similar", () => ({ TMDB_TIMEOUT_MS: 3000, getTmdbRelatedIdsStrict: async (id: number) => ({ recommended: related.byId[id] ?? related.ids, similar: [] }) }));

import { fetchTrendingIds, friendLine, getFriendsPicks, getSeeds, inOrder, loadSections, seedSimilarIds, tmdbTrendingIds } from "./home-sections-data";
import { blockUser } from "./friends";
import { MIN_TITLES, SECTION_KEYS } from "./home-sections";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { DEFAULT_SHOW_FILTERS, type ShowFilters } from "./show-filters";
import { queryMovies } from "./movies-query";

const db = drizzle("memory://", { schema: s });
const mf = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], minCritics: 0, minAudience: 0, minVotes: 0, ...o });
const sf = (o: Partial<ShowFilters> = {}): ShowFilters => ({ ...DEFAULT_SHOW_FILTERS, languages: [], minCritics: 0, minAudience: 0, minVotes: 0, ...o });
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

const home = (o: Partial<MovieFilters> = {}) => ({ scope: "home" as const, country: "US" as const, filters: mf(o) });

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
    const r = sec(await loadSections(db, { scope: "theaters", country: "US", filters: mf() }, ["popular"], null), "popular")!;
    expect(ids(r)).toEqual([20, 21, 22]);
    expect(r.tab).toBe("Popular in theaters");
    expect(r.items[0].logo).toBeNull();
  });

  it("TV: shows, most popular first", async () => {
    const r = sec(await loadSections(db, { scope: "tv", country: "US", filters: sf() }, ["popular"], null), "popular")!;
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
    const r = sec(await loadSections(db, { scope: "tv", country: "US", filters: sf() }, ["trending"], null), "trending")!;
    expect(r.items.map((i) => i.id)).toEqual([4, 3, 2, 1]);
  });

  it("fetchTrendingIds throws on ANY failed page (so `use cache` never stores a failure or a half list), with a 3 s timeout on each call", async () => {
    const calls: { url: string; signal?: AbortSignal }[] = [];
    const ok = (id: number[]) => ({ ok: true, json: async () => ({ results: id.map((i) => ({ id: i })) }) });
    const make = (page2: unknown) => (async (url: string, init?: { signal?: AbortSignal }) => {
      calls.push({ url, signal: init?.signal });
      return String(url).includes("page=2") ? page2 : ok([1, 2, 2]);
    }) as unknown as typeof fetch;
    expect(await fetchTrendingIds("movie", "t", make(ok([3, 1])))).toEqual([1, 2, 3]);
    expect(calls.every((c) => c.signal instanceof AbortSignal)).toBe(true);
    await expect(fetchTrendingIds("movie", "t", make({ ok: false, status: 500 }))).rejects.toThrow(/page 2/); // page 2 fails
    await expect(fetchTrendingIds("tv", "t", (async () => { throw new Error("timeout"); }) as unknown as typeof fetch)).rejects.toThrow("timeout");
    await expect(fetchTrendingIds("tv", "t", (async () => ({ ok: true, json: async () => { throw new Error("bad json"); } })) as unknown as typeof fetch)).rejects.toThrow("bad json");
  });

  it("a failing page 2 on the wire gives no trending section (and the wrapper answers [] instead of throwing)", async () => {
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("page=2") ? { ok: false, status: 503 } : { ok: true, json: async () => ({ results: [{ id: 1 }, { id: 2 }, { id: 3 }] }) }));
    expect(await tmdbTrendingIds("movie")).toEqual([]);
    expect(sec(await loadSections(db, home(), ["trending"], null), "trending")).toBeUndefined();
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
    const r = sec(await loadSections(db, { scope: "tv", country: "US", filters: sf() }, ["because"], "a"), "because")!;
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

  it("privacy: a stranger with public shelves, a friend without a handle, and a blocked person are never shown", async () => {
    await db.update(s.userSettings).set({ shelvesVisibility: "public" }).where(eq(s.userSettings.userId, "d"));
    await shelf("d", 1, "watched"); // d is public but not my friend
    await friends("a", "d");
    await db.update(s.userSettings).set({ handle: null }).where(eq(s.userSettings.userId, "d")); // now a friend, but no handle
    await shelf("b", 2, "watched");
    expect((await getFriendsPicks(db, "a", "movie")).map((p) => p.tmdbId)).toEqual([2]);
    // blocking b through the real flow removes the friendship, and b's picks go with it
    await blockUser(db as never, "a", "u_bbb");
    expect(await getFriendsPicks(db, "a", "movie")).toEqual([]);
  });

  it("an explicit block row hides a friend by itself (either direction), even if the friendship is still there", async () => {
    await shelf("b", 1, "watched");
    await shelf("e", 2, "watched");
    expect((await getFriendsPicks(db, "a", "movie")).map((p) => p.tmdbId).sort()).toEqual([1, 2]);
    await db.insert(s.userBlocks).values({ blockerId: "a", blockedId: "b" });
    await db.insert(s.userBlocks).values({ blockerId: "e", blockedId: "a" });
    expect(await getFriendsPicks(db, "a", "movie")).toEqual([]);
  });

  it("friendships in both directions (I asked / they asked) count; pending and declined don't", async () => {
    await db.insert(s.friendships).values({ requesterId: "d", addresseeId: "a", status: "pending" });
    await shelf("d", 1, "watched");
    await shelf("b", 2, "watched"); // a → b (I asked)
    await shelf("c", 3, "watched");
    await db.update(s.userSettings).set({ shelvesVisibility: "friends" }).where(eq(s.userSettings.userId, "c")); // c → a (they asked)
    expect((await getFriendsPicks(db, "a", "movie")).map((p) => p.tmdbId).sort()).toEqual([2, 3]);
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

  it("Coming soon never has sections, even when the loader is asked", async () => {
    expect(await loadSections(db, home({ when: "soon" }), ["popular", "trending"], null)).toEqual([]);
    expect(await loadSections(db, { scope: "tv", country: "US", filters: sf({ when: "soon" }) }, ["popular"], null)).toEqual([]);
  });

  it("Because: seed lookups run together, the first seed with enough titles wins, and the injected (cached) lookup gets ids only", async () => {
    await shelf("a", 1, "watched", { rating: 20, days: 1 });
    await shelf("a", 2, "watched", { rating: 18, days: 2 });
    await shelf("a", 3, "watched", { rating: 16, days: 3 });
    const asked: number[] = [];
    const similarIds = async (_m: "movie" | "tv", seed: { tmdbId: number }) => {
      asked.push(seed.tmdbId);
      return seed.tmdbId === 1 ? [4, 5] : [4, 5, 7, 8]; // seed 1 has too few
    };
    const r = sec(await loadSections(db, home(), ["because"], "a", new Date(), { similarIds }), "because")!;
    expect(asked.sort()).toEqual([1, 2, 3]);
    expect(r.tab).toBe("Because you liked Movie 2");
    expect(ids(r)).toEqual([4, 5, 7, 8]);
  });

  it("Because: a failing seed lookup (TMDB down) is skipped, not fatal", async () => {
    await shelf("a", 1, "watched", { rating: 20, days: 1 });
    await shelf("a", 2, "watched", { rating: 18, days: 2 });
    const similarIds = async (_m: "movie" | "tv", seed: { tmdbId: number }) => {
      if (seed.tmdbId === 1) throw new Error("TMDB down");
      return [4, 5, 7];
    };
    expect(ids(sec(await loadSections(db, home(), ["because"], "a", new Date(), { similarIds }), "because")!)).toEqual([4, 5, 7]);
  });

  it("seedSimilarIds returns ids only (no Not interested, no loading); Not interested is applied by the section", async () => {
    await shelf("a", 1, "watched", { rating: 20 });
    related.byId[1] = [5, 2, 3, 4];
    const seed = { tmdbId: 1, title: "Movie 1", language: "en" };
    const raw = await seedSimilarIds(db, "movie", seed, mf(), "US");
    expect(raw.slice(0, 4)).toEqual([5, 2, 3, 4]);
    await db.insert(s.userNotInterested).values({ userId: "a", mediaType: "movie", tmdbId: 5 });
    expect(await seedSimilarIds(db, "movie", seed, mf(), "US")).toEqual(raw); // same answer for everybody
    const r = sec(await loadSections(db, home(), ["because"], "a"), "because")!;
    expect(ids(r)).not.toContain(5);
  });

  it("a long id list is cut to the section's own first 100 before the query (its order, not the page's sort)", async () => {
    const many = [...Array.from({ length: 120 }, (_, i) => 1000 + i), 7, 3];
    related.byId[1] = many; // unknown ids: nothing to show, but the call must not throw
    await shelf("a", 1, "watched", { rating: 20 });
    const similarIds = async () => [...many];
    expect(await loadSections(db, home(), ["because"], "a", new Date(), { similarIds })).toEqual([]); // 7 and 3 are past the cap
  });

  it("inOrder keeps only the ids given, in their order", () => {
    expect(inOrder([{ id: 1 }, { id: 2 }, { id: 3 }], [3, 1, 9], (x) => x.id)).toEqual([{ id: 3 }, { id: 1 }]);
  });

  it("queryMovies `ids`: only those ids (an empty list matches nothing); the page's filters still apply", async () => {
    expect((await queryMovies(db, mf(), { country: "US", ids: [] })).items).toEqual([]);
    expect((await queryMovies(db, mf({ languages: ["en"] }), { country: "US", ids: [1, 6, 23], limit: 10 })).items.map((m) => m.tmdbId)).toEqual([1]);
  });
});
