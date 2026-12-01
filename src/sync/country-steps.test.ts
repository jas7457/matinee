import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { addDays, todayUS } from "../lib/format";
import { makeDb, mkUser } from "../test/tv-helpers";
import { applyFlags, clearDropped, collectCandidates, runTheatersSync } from "./theaters";
import { clearPassed, collectCandidates as collectUpcoming } from "./upcoming";
import { discoverPasses, dueForRatings, readyKey, relist, type SyncDb } from "./run";
import { dueWatchlistMovies, notifyNowInTheaters, notifyNowStreaming } from "./watchlist";
import { dueWatchlistShows, notifyOnYourServices } from "./tv-notify";
import { buildQueue, dueShowRatings, syncShow, tvPasses } from "./tv";
import { runBackfillSync } from "./backfill";
import { saveLinks } from "./links";
import * as tmdb from "../lib/tmdb";

const h = vi.hoisted(() => ({ countries: ["US", "CA"] as string[] }));
vi.mock("../lib/countries", async (orig) => ({ ...(await orig<typeof import("../lib/countries")>()), syncCountries: () => h.countries }));

const { movies, titleCountry, availability, providers, services, notifications, userTitles, userSettings, syncState, shows, showAvailability, ratings } = schema;
const TODAY = todayUS();
const day = (n: number) => addDays(TODAY, n);
let db: SyncDb;
beforeAll(async () => {
  db = await makeDb("country-steps");
});
beforeEach(async () => {
  h.countries = ["US", "CA"];
  for (const t of [notifications, userTitles, availability, showAvailability, ratings, titleCountry, movies, shows, userSettings, syncState, providers, services, schema.user]) await db.delete(t);
  await db.insert(services).values([{ key: "netflix", name: "Netflix" }, { key: "crave", name: "Crave" }]);
  await db.insert(providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 230, name: "Crave", serviceKey: "crave" }]);
});
afterEach(() => vi.unstubAllGlobals());

const movie = (id: number, o: Partial<typeof movies.$inferInsert> = {}) => db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, runtime: 100, tmdbVoteCount: 500, ...o });
const ca = (id: number, o: Partial<typeof titleCountry.$inferInsert> = {}) => db.insert(titleCountry).values({ mediaType: "movie", tmdbId: id, country: "CA", isAvailable: false, isListed: false, ...o });
const caRow = async (id: number, kind: "movie" | "tv" = "movie") => (await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, kind), eq(titleCountry.tmdbId, id), eq(titleCountry.country, "CA"))))[0];
const usRow = async (id: number) => (await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, id), eq(titleCountry.country, "US"))))[0];
const setCountry = (u: string, c: string | null) => db.insert(userSettings).values({ userId: u, country: c }).onConflictDoUpdate({ target: userSettings.userId, set: { country: c } });
const ready = () => db.insert(syncState).values({ key: readyKey("CA"), value: { at: "x" } });

/** Record the TMDB URLs fetched; every answer is an empty page. */
function recordUrls() {
  const urls: URL[] = [];
  process.env.TMDB_READ_TOKEN = "t";
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const u = new URL(String(input));
    urls.push(u);
    return new Response(JSON.stringify({ page: 1, total_pages: 1, total_results: 0, results: [] }), { status: 200 });
  });
  return urls;
}

describe("discovery asks TMDB about the right country", () => {
  it("new-release passes: the US ones by release type, Canada's by what can be watched there (primary release date, no `region`)", async () => {
    const passes = discoverPasses();
    expect(passes.filter((p) => p.country === "US")).toHaveLength(6);
    expect(passes.filter((p) => p.country === "CA").map((p) => p.releaseTypes)).toEqual([undefined, undefined]);
    const urls = recordUrls();
    await tmdb.discoverWatchable({ page: 1, country: "CA", monetization: "flatrate|free|ads", releaseDateGte: "2025-01-01", minVotes: 3 });
    const q = urls[0].searchParams;
    expect(urls[0].pathname).toBe("/3/discover/movie");
    expect(q.get("watch_region")).toBe("CA");
    expect(q.get("primary_release_date.gte")).toBe("2025-01-01");
    expect(q.get("vote_count.gte")).toBe("3");
    expect(q.has("region")).toBe(false);
    expect(q.has("with_release_type")).toBe(false);
  });

  it("the back catalog year: US keeps region + release types; Canada uses watch_region + primary dates", async () => {
    const urls = recordUrls();
    await tmdb.discoverYear({ page: 1, year: 2015, minVotes: 100 });
    await tmdb.discoverYear({ page: 1, year: 2015, minVotes: 100, country: "CA" });
    const [us, can] = urls.map((u) => u.searchParams);
    expect([us.get("region"), us.get("watch_region"), us.get("with_release_type")]).toEqual(["US", "US", "2|3|4|5"]);
    expect([can.get("region"), can.get("watch_region"), can.get("with_release_type"), can.get("primary_release_date.gte"), can.get("primary_release_date.lte")]).toEqual([null, "CA", null, "2015-01-01", "2015-12-31"]);
  });

  it("theaters and Coming soon candidates are the country's own lists", async () => {
    const urls = recordUrls();
    await collectCandidates(TODAY, undefined, "CA");
    expect(urls.map((u) => `${u.pathname}?${u.searchParams.get("region")}`)).toEqual(["/3/movie/now_playing?CA", "/3/discover/movie?CA"]);
    urls.length = 0;
    await collectUpcoming(TODAY, undefined, "CA");
    expect(urls.every((u) => u.searchParams.get("region") === "CA")).toBe(true);
  });

  it("the back catalog has its own cursor per country and fetches that country's year lists", async () => {
    const urls = recordUrls();
    const synced: number[] = [];
    await runBackfillSync(db, async (_d, id) => void synced.push(id), { deadline: Date.now() + 200, relistAll: async () => 0, country: "CA" });
    const [row] = await db.select().from(syncState).where(eq(syncState.key, "backfill:CA"));
    expect(row).toBeTruthy();
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => u.searchParams.get("watch_region") === "CA" && !u.searchParams.has("region"))).toBe(true);
    expect((await db.select().from(syncState).where(eq(syncState.key, "backfill"))).length).toBe(0);
  });

  it("TV: the announced-premiere pass runs once; every watchable pass runs for each country", () => {
    const passes = tvPasses(TODAY);
    expect(passes.filter((p) => p.kind === "upcoming")).toHaveLength(1);
    const withCountry = passes.filter((p) => p.params.country === "CA");
    const withoutCountry = passes.filter((p) => p.kind !== "upcoming" && p.params.country === undefined);
    expect(withCountry).toHaveLength(withoutCountry.length);
    h.countries = ["US"];
    expect(tvPasses(TODAY).some((p) => p.params.country === "CA")).toBe(false);
  });
});

describe("theaters, Coming soon and ratings per country", () => {
  it("the Canadian theaters step flags a movie in Canada only; the US flag is untouched", async () => {
    await movie(1, { adult: false, tmdbPopularity: 50 });
    await ca(1, { theatricalDate: day(-3), isAvailable: false });
    const flagged = await applyFlags(db, [1], new Set([1]), TODAY, new Date(), "CA");
    expect(flagged).toBe(1);
    expect(await caRow(1)).toMatchObject({ inTheaters: true, inTheatersSince: TODAY });
    expect((await usRow(1)).inTheaters).toBe(false);
    // Dropped from the lists: cleared in Canada.
    expect(await clearDropped(db, [], "CA")).toBe(1);
    expect((await caRow(1)).inTheaters).toBe(false);
  });

  it("a Canadian title with no Canadian theatrical date cannot be flagged (the US date is never lent)", async () => {
    await movie(2, { tmdbPopularity: 50, usTheatricalDate: day(-3) });
    await ca(2, { theatricalDate: null });
    expect(await applyFlags(db, [2], new Set([2]), TODAY, new Date(), "CA")).toBe(0);
  });

  it("runTheatersSync walks one country's candidates with that country's own state", async () => {
    await movie(3, { tmdbPopularity: 50 });
    await ca(3, { theatricalDate: day(-2) });
    const s = await runTheatersSync(db, async () => {}, { deadline: Date.now() + 5000, country: "CA", collect: async () => ({ nowPlaying: [3], discover: [] }) });
    expect(s).toMatchObject({ done: true, flagged: 1 });
    expect((await caRow(3)).inTheaters).toBe(true);
    expect((await db.select().from(syncState).where(eq(syncState.key, "theaters:CA"))).length).toBe(1);
    expect((await db.select().from(syncState).where(eq(syncState.key, "theaters"))).length).toBe(0);
  });

  it("clearPassed drops a Canadian announced date once its grace period is over, and only that country's", async () => {
    await movie(4);
    await ca(4, { upcomingHomeDate: day(-10), upcomingHomeService: "netflix", upcomingHomeFallback: true, upcomingTheatricalDate: day(5) });
    expect(await clearPassed(db, TODAY, "CA")).toBe(1);
    expect(await caRow(4)).toMatchObject({ upcomingHomeDate: null, upcomingHomeService: null, upcomingHomeFallback: false, upcomingTheatricalDate: day(5) });
  });

  it("the ratings queue includes a title that only Canada lists, in theaters, or announces", async () => {
    await movie(5); // not US-anything
    await ca(5, { isAvailable: true, isListed: true, firstReleaseDate: "2026-02-01", homeReleaseDate: "2026-02-10" });
    await movie(6);
    await ca(6, { inTheaters: true });
    await movie(7);
    await ca(7, { upcomingHomeDate: day(10) });
    await movie(8); // nobody's
    const rows = await dueForRatings(db, 50);
    expect(rows.map((r) => r.id).sort()).toEqual([5, 6, 7]);
    expect(rows.find((r) => r.id === 5)?.home).toBe("2026-02-10");
    expect(rows.find((r) => r.id === 6)?.inTheaters).toBe(true);
  });

  it("relist re-evaluates Canada's listing when the IMDb votes arrive", async () => {
    await movie(9, { tmdbVoteCount: 3 });
    await ca(9, { isAvailable: true, isListed: false, firstReleaseDate: "2026-02-01" });
    await db.insert(ratings).values({ movieId: 9, imdbVotes: 5000 });
    await relist(db, [9]);
    expect((await caRow(9)).isListed).toBe(true);
  });
});

describe("notifications follow the person's own country", () => {
  const waiting = (u: string, id: number, daysAgo = 5) => db.insert(userTitles).values({ userId: u, mediaType: "movie", tmdbId: id, status: "want_to_watch", availableAtAdd: false, addedAt: new Date(Date.now() - daysAgo * 86_400_000), statusChangedAt: new Date(Date.now() - daysAgo * 86_400_000) });
  beforeEach(async () => {
    await mkUser(db, "us");
    await mkUser(db, "ca");
    await setCountry("ca", "CA");
  });

  it("now streaming: a Canadian is told when it reaches a Canadian service (named), not when it reaches a US one", async () => {
    await movie(1);
    await waiting("us", 1);
    await waiting("ca", 1);
    await ready();
    // On Netflix in the US only: the US person is told, the Canadian is not.
    await db.update(movies).set({ isAvailable: true }).where(eq(movies.tmdbId, 1));
    await db.insert(availability).values({ movieId: 1, providerId: 8, type: "flatrate", country: "US" });
    expect(await notifyNowStreaming(db)).toBe(1);
    expect((await db.select().from(notifications)).map((n) => n.userId)).toEqual(["us"]);
    // Then Crave in Canada.
    await ca(1, { isAvailable: true, isListed: true });
    await db.insert(availability).values({ movieId: 1, providerId: 230, type: "flatrate", country: "CA" });
    expect(await notifyNowStreaming(db)).toBe(1);
    const mine = (await db.select().from(notifications)).find((n) => n.userId === "ca");
    expect(mine?.payload).toEqual({ services: ["Crave"] });
  });

  it("nothing is sent to a country that is still being collected", async () => {
    await movie(2);
    await waiting("ca", 2);
    await ca(2, { isAvailable: true, isListed: true });
    await db.insert(availability).values({ movieId: 2, providerId: 230, type: "flatrate", country: "CA" });
    expect(await notifyNowStreaming(db)).toBe(0);
    await ready();
    expect(await notifyNowStreaming(db)).toBe(1);
  });

  it("the re-check list is about availability in the person's country", async () => {
    await movie(3, { isAvailable: true, detailsFetchedAt: new Date(Date.now() - 3 * 86_400_000) }); // on a US service
    await waiting("us", 3);
    await waiting("ca", 3);
    expect(await dueWatchlistMovies(db)).toEqual([3]); // the Canadian still waits for it: re-check
    await db.delete(userTitles).where(eq(userTitles.userId, "ca"));
    expect(await dueWatchlistMovies(db)).toEqual([]);
  });

  it("a stored country nobody can pick any more is the default one, here as on the pages", async () => {
    await mkUser(db, "gb");
    await setCountry("gb", "GB");
    await movie(5, { isAvailable: true, detailsFetchedAt: new Date(Date.now() - 3 * 86_400_000) }); // on a US service
    await waiting("gb", 5);
    expect(await dueWatchlistMovies(db)).toEqual([]); // judged in the US, where it is available (not in "GB", where nothing is)
  });

  it("now in theaters: the Canadian's own opening date (never the US one)", async () => {
    await movie(4, { usTheatricalDate: day(-1) });
    await waiting("ca", 4, 9);
    await ready();
    await ca(4, { theatricalDate: null });
    expect(await notifyNowInTheaters(db)).toBe(0);
    await db.update(titleCountry).set({ theatricalDate: day(-1) }).where(and(eq(titleCountry.tmdbId, 4), eq(titleCountry.country, "CA")));
    expect(await notifyNowInTheaters(db)).toBe(1);
  });
});

describe("direct links belong to the reference country", () => {
  it("replacing a movie's links leaves another country's links alone", async () => {
    await movie(31);
    await db.insert(schema.watchLinks).values({ movieId: 31, country: "CA", serviceKey: "crave", type: "flatrate", link: "https://crave.example/31" });
    await saveLinks(db, [{ movieId: 31, rows: [{ serviceKey: "netflix", type: "flatrate", link: "https://netflix.example/31", videoLink: null }] }], new Date());
    expect((await db.select().from(schema.watchLinks)).map((r) => `${r.country}:${r.serviceKey}`).sort()).toEqual(["CA:crave", "US:netflix"]);
    await saveLinks(db, [{ movieId: 31, rows: [] }], new Date()); // the US ones went; Canada's stay
    expect((await db.select().from(schema.watchLinks)).map((r) => `${r.country}:${r.serviceKey}`)).toEqual(["CA:crave"]);
  });
});

describe("TV in two countries", () => {
  const mockShow = (o: { us?: unknown[]; ca?: unknown[] }) => {
    process.env.TMDB_READ_TOKEN = "t";
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(String(input));
      if (!url.pathname.startsWith("/3/tv/")) return new Response("nope", { status: 404 });
      const wp: Record<string, unknown> = {};
      if (o.us) wp.US = { flatrate: o.us };
      if (o.ca) wp.CA = { flatrate: o.ca };
      return new Response(
        JSON.stringify({
          id: Number(url.pathname.split("/").pop()), name: "Show", original_name: "Show", poster_path: null, first_air_date: day(-200), last_air_date: day(-10), status: "Returning Series", vote_count: 500, popularity: 30,
          genres: [{ id: 18, name: "Drama" }], seasons: [{ season_number: 1, air_date: day(-200), episode_count: 8 }], number_of_seasons: 1, number_of_episodes: 8,
          "watch/providers": { results: wp },
          content_ratings: { results: [{ iso_3166_1: "US", rating: "TV-MA" }, { iso_3166_1: "CA", rating: "18+" }] },
        }),
        { status: 200 },
      );
    });
  };
  const prov = (id: number, name: string) => ({ provider_id: id, provider_name: name, logo_path: "/l.jpg", display_priority: 1 });

  it("a show is available, listed and rated per country from one details call; a show nobody in Canada can watch has no Canadian row", async () => {
    mockShow({ us: [prov(8, "Netflix")], ca: [prov(230, "Crave")] });
    await syncShow(db, 101);
    expect(await caRow(101, "tv")).toMatchObject({ isAvailable: true, isListed: true, certification: "18+", firstSeenAvailable: null });
    expect((await db.select().from(titleCountry).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, 101), eq(titleCountry.country, "US"))))[0]).toMatchObject({ isAvailable: true, certification: "TV-MA" });
    expect((await db.select().from(showAvailability)).map((r) => `${r.country}:${r.providerId}`).sort()).toEqual(["CA:230", "US:8"]);
    mockShow({ us: [prov(8, "Netflix")] });
    await syncShow(db, 102);
    expect(await caRow(102, "tv")).toBeUndefined();
  });

  it("once Canada is ready a new arrival is first seen that day; Canada dropping a show clears its availability there", async () => {
    await ready();
    mockShow({ us: [prov(8, "Netflix")], ca: [prov(230, "Crave")] });
    await syncShow(db, 103);
    expect((await caRow(103, "tv")).firstSeenAvailable).toBe(new Date().toISOString().slice(0, 10));
    mockShow({ us: [prov(8, "Netflix")] });
    await syncShow(db, 103);
    expect(await caRow(103, "tv")).toMatchObject({ isAvailable: false });
    expect((await db.select().from(showAvailability)).map((r) => r.country)).toEqual(["US"]);
  });

  it("a show only Canada lists is still refreshed, rated and re-checked on schedule (the US columns say nothing about it)", async () => {
    const old = new Date(Date.now() - 40 * 86_400_000);
    // 201: only Canada has it (the US columns are empty). 202: nobody anywhere.
    for (const id of [201, 202]) await db.insert(shows).values({ tmdbId: id, name: `S${id}`, sortName: `s${id}`, firstAirDate: day(-100), lastAirDate: day(-10), latestSeasonAirDate: day(-100), status: "Ended", detailsFetchedAt: old, tmdbVoteCount: 500 });
    await db.delete(titleCountry).where(eq(titleCountry.mediaType, "tv"));
    await db.insert(titleCountry).values({ mediaType: "tv", tmdbId: 201, country: "CA", isAvailable: true, isListed: true });
    expect(await buildQueue(db, [], new Date())).toEqual([201]);
    expect((await dueShowRatings(db, 10)).map((r) => r.id)).toEqual([201]);
  });

  it("a saved show is re-checked until it is available in the person's own country", async () => {
    await db.insert(shows).values({ tmdbId: 203, name: "S203", sortName: "s203", isAvailable: true, detailsFetchedAt: new Date(Date.now() - 3 * 86_400_000) }); // on a US service
    await mkUser(db, "ca", []);
    await mkUser(db, "us", []);
    await setCountry("ca", "CA");
    for (const u of ["ca", "us"]) await db.insert(userTitles).values({ userId: u, mediaType: "tv", tmdbId: 203, status: "want_to_watch", availableAtAdd: false });
    await db.update(titleCountry).set({ isAvailable: true }).where(and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, 203), eq(titleCountry.country, "US")));
    expect(await dueWatchlistShows(db)).toEqual([203]); // the Canadian still waits for it
    await db.insert(titleCountry).values({ mediaType: "tv", tmdbId: 203, country: "CA", isAvailable: true }).onConflictDoUpdate({ target: [titleCountry.mediaType, titleCountry.tmdbId, titleCountry.country], set: { isAvailable: true } });
    expect(await dueWatchlistShows(db)).toEqual([]);
  });

  it("'arrives on my services' looks at the person's own country and its services", async () => {
    mockShow({ us: [prov(8, "Netflix")], ca: [prov(230, "Crave")] });
    await syncShow(db, 104);
    await mkUser(db, "ca", ["crave"]);
    await mkUser(db, "us", ["crave"]); // a US person who saved a Canadian service
    await setCountry("ca", "CA");
    for (const u of ["ca", "us"]) await db.insert(userTitles).values({ userId: u, mediaType: "tv", tmdbId: 104, status: "want_to_watch", availableAtAdd: false, addedAt: new Date(Date.now() - 86_400_000), statusChangedAt: new Date(Date.now() - 86_400_000) });
    await ready();
    expect(await notifyOnYourServices(db)).toBe(1);
    const [n] = await db.select().from(notifications);
    expect(n).toMatchObject({ userId: "ca", type: "tv_on_your_services", payload: { services: ["Crave"] } });
  });
});
