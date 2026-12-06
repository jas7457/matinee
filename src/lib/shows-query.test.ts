import { beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { addDays, todayUS } from "./format";
import { DEFAULT_SHOW_FILTERS, type ShowFilters } from "./show-filters";
import { countShows, getShowDetail, getShowFilterOptions, getShowsByIds, getSimilarShows, queryShows, type ShowScope } from "./shows-query";

const db = drizzle("memory://", { schema: s });
const today = todayUS();
const day = (n: number) => addDays(today, n);
// Review-count minimums at "Any" (nothing hidden for having few reviews): most tests here are about other filters. The rule has its own tests (`review-count rule`).
const f = (o: Partial<ShowFilters> = {}): ShowFilters => ({ ...DEFAULT_SHOW_FILTERS, languages: [], minCritics: 0, minAudience: 0, minVotes: 0, ...o });
const ids = async (o: Partial<ShowFilters> = {}, scope: ShowScope = "now") => (await queryShows(db, f(o), scope, 1, { country: "US", limit: 100 })).items.map((i) => i.tmdbId);
const t = { minCritics: 20, minAudience: 500, minVotes: 1000 };

async function show(id: number, o: Partial<typeof s.shows.$inferInsert> & { genres?: number[]; providers?: [number, s.AvailabilityType][] } = {}) {
  const { genres: gs, providers: ps, ...rest } = o;
  await db.insert(s.shows).values({
    tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, originalLanguage: "en", tmdbPopularity: 1, isListed: true, isAvailable: true, status: "Returning Series",
    firstAirDate: "2020-01-01", numberOfSeasons: 2, ...rest,
  });
  for (const g of gs ?? []) await db.insert(s.showGenres).values({ showId: id, genreId: g });
  for (const [p, type] of ps ?? [[8, "flatrate"]]) await db.insert(s.showAvailability).values({ showId: id, providerId: p, type });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix", sortOrder: 1, isFeatured: true }, { key: "hulu", name: "Hulu", sortOrder: 2 }, { key: "tubi", name: "Tubi", sortOrder: 3 }, { key: "apple-tv-store", name: "Apple TV Store", sortOrder: 4 }]);
  await db.insert(s.providers).values([
    { id: 8, name: "Netflix", logoPath: "/n.png", serviceKey: "netflix" },
    { id: 15, name: "Hulu", logoPath: "/h.png", serviceKey: "hulu" },
    { id: 73, name: "Tubi TV", logoPath: "/t.png", serviceKey: "tubi" },
    { id: 2, name: "Apple TV", logoPath: "/a.png", serviceKey: "apple-tv-store" },
  ]);
  // Now (listed + available), newest season first: 1 (S3 3 days ago, new ep tomorrow), 2 (S5 60 days ago), 3 (ended 2019, S6 in 2019), 4 (S1 a year ago, Hulu), 5 (Tubi, French, Reality, 30 min)
  await show(1, { latestSeasonNumber: 3, latestSeasonAirDate: day(-3), nextEpisodeAirDate: day(1), lastAirDate: day(-3), genres: [18], tmdbPopularity: 50, numberOfSeasons: 3, episodeRunTime: 60 });
  await show(2, { latestSeasonNumber: 5, latestSeasonAirDate: day(-60), lastAirDate: day(-20), genres: [18, 10765], tmdbPopularity: 90, episodeRunTime: 45, numberOfSeasons: 5 });
  await show(3, { status: "Ended", firstAirDate: "2012-03-01", latestSeasonNumber: 6, latestSeasonAirDate: "2019-04-01", lastAirDate: "2019-06-01", genres: [35], tmdbPopularity: 5, episodeRunTime: 22, numberOfSeasons: 6, name: "The Zebra Show", sortName: "zebra show" });
  await show(4, { latestSeasonNumber: 1, latestSeasonAirDate: day(-365), lastAirDate: day(-300), providers: [[15, "flatrate"]], genres: [18], numberOfSeasons: 1, name: "Alpha", sortName: "alpha" });
  await show(5, { originalLanguage: "fr", latestSeasonNumber: 2, latestSeasonAirDate: day(-5), lastAirDate: day(-5), providers: [[73, "ads"], [2, "rent"]], genres: [10764], episodeRunTime: 30, tmdbPopularity: 20 });
  // Not on Now: 6 unlisted, 7 listed but not available (only a rental... none), 8 adult-free upcoming series premiere, 9 returning w/ next season ahead (also on Now), 10 premiere in 400 days (out of window), 11 date came 3 days ago and not on a service ("out today"), 12 date came but available
  await show(6, { isListed: false, latestSeasonAirDate: day(-1), latestSeasonNumber: 1 });
  await show(7, { isAvailable: false, providers: [] });
  await show(8, { isAvailable: false, providers: [], firstAirDate: day(40), latestSeasonNumber: null, latestSeasonAirDate: null, nextSeasonNumber: 1, nextSeasonAirDate: day(40), status: "Planned", numberOfSeasons: null, tmdbPopularity: 70, networks: [{ id: 213, name: "Netflix", logo: null, service: "netflix" }], genres: [18] });
  await show(9, { latestSeasonNumber: 2, latestSeasonAirDate: day(-300), nextSeasonNumber: 3, nextSeasonAirDate: day(10), lastAirDate: day(-280), tmdbPopularity: 30, providers: [[15, "flatrate"]], numberOfSeasons: 2 });
  await show(10, { isAvailable: false, providers: [], nextSeasonNumber: 1, nextSeasonAirDate: day(400), latestSeasonNumber: null, latestSeasonAirDate: null });
  await show(11, { isAvailable: false, providers: [], nextSeasonNumber: 1, nextSeasonAirDate: day(-3), latestSeasonNumber: null, latestSeasonAirDate: null, tmdbPopularity: 10 });
  await show(12, { nextSeasonNumber: 4, nextSeasonAirDate: day(-3), latestSeasonNumber: 3, latestSeasonAirDate: day(-400), providers: [[8, "flatrate"]], tmdbPopularity: 40 });
  await db.insert(s.tvGenres).values([{ id: 18, name: "Drama" }, { id: 35, name: "Comedy" }, { id: 10765, name: "Sci-Fi & Fantasy" }, { id: 10764, name: "Reality" }]).onConflictDoNothing();
  await db.insert(s.showRatings).values([
    { showId: 1, rtCritic: 90, rtCriticCount: 100, rtAudience: 70, rtAudienceCount: 2000, imdbRating: 8.0, imdbVotes: 50000 },
    { showId: 2, rtCritic: 70, rtCriticCount: 60, rtAudience: 95, rtAudienceCount: 9000, imdbRating: 8.9, imdbVotes: 200000 },
    { showId: 3, rtCritic: 99, rtCriticCount: 5, rtAudience: 50, rtAudienceCount: 800, imdbRating: 6.0, imdbVotes: 400 }, // 99% on 5 reviews doesn't count; IMDb under the vote minimum
    { showId: 9, rtCritic: 85, rtCriticCount: 40 },
  ]);
});

describe("Now", () => {
  it("lists listed + available shows, newest season premiere first (ties: last aired)", async () => {
    // 12 (S3 400 days ago) and 9 (S2 300 days ago), 4 (365 days ago) sit by their dates
    expect(await ids()).toEqual([1, 5, 2, 9, 4, 12, 3]);
  });
  it("sorts: Tomatometer (only trusted scores count), Popcornmeter, IMDb, Title A–Z, Most popular", async () => {
    // One minimum at a time ("Any" for the other two keeps a show that has that score at all); shows with no ratings row are hidden then,
    // unless their season premiered in the last 14 days (5: 5 days ago, no ratings row: kept by the grace, listed with the unscored).
    expect(await ids({ sort: "tomatometer", minCritics: 20 })).toEqual([1, 9, 2, 5, 3]); // 3's 99% has 5 reviews: no score; 9 has 85 (40 critics)
    expect((await ids({ sort: "popcornmeter", minAudience: 500 })).slice(0, 2)).toEqual([2, 1]);
    expect((await ids({ sort: "imdb", minVotes: 1000 })).slice(0, 2)).toEqual([2, 1]); // 3's IMDb has 400 votes (< 1,000): doesn't count
    const byTitle = await ids({ sort: "title" });
    expect(byTitle[0]).toBe(4); // "Alpha"
    expect(byTitle[byTitle.length - 1]).toBe(3); // "The Zebra Show" sorts as "zebra show"
    expect((await ids({ sort: "popular" }))[0]).toBe(2);
  });
  it("filters: services, how you watch, genres, language, length, status, released", async () => {
    expect((await ids({ services: ["hulu"] })).sort((a, b) => a - b)).toEqual([4, 9]);
    expect((await ids({ types: ["free"] }))).toEqual([5]); // ads count as free
    expect((await ids({ types: ["rent"] }))).toEqual([5]);
    expect((await ids({ types: ["subscription"], services: ["netflix"] })).sort((a, b) => a - b)).toEqual([1, 2, 3, 12]);
    expect((await ids({ genres: [10765] }))).toEqual([2]);
    expect((await ids({ languages: ["fr"] }))).toEqual([5]);
    expect((await ids({ languages: ["en"] }))).not.toContain(5);
    expect((await ids({ maxLen: 30 })).sort()).toEqual([3, 5]); // unknown runtimes don't pass
    expect((await ids({ status: ["ended"] }))).toEqual([3]);
    expect((await ids({ status: ["returning"] }))).not.toContain(3);
    expect((await ids({ status: ["returning", "ended"] })).length).toBe(7);
    expect((await ids({ releasedFrom: 2010, releasedTo: 2015 }))).toEqual([3]);
  });
  it("minimum scores respect the review-count minimums (and a show with no score never passes)", async () => {
    expect((await ids({ ...t, minRt: 80 })).sort()).toEqual([1, 9]);
    expect((await ids({ ...t, minRt: 80, minCritics: 50 })).sort()).toEqual([1]);
    expect((await ids({ ...t, minPop: 90 }))).toEqual([2]);
    expect((await ids({ ...t, minImdb: 8 })).sort()).toEqual([1, 2]);
    expect((await ids({ ...t, minRt: 90, minCritics: 3 })).sort()).toEqual([1, 3]);
  });
  it("newest first is one plain list: the latest season's premiere first, recent ones on top (no rail split)", async () => {
    const list = await ids();
    expect(list.slice(0, 2)).toEqual([1, 5]);
    const { items } = await queryShows(db, f(), "now", 1, { country: "US" });
    expect(items.map((i) => i.tmdbId)).toEqual(list);
    expect(items.filter((i) => i.recent).map((i) => i.tmdbId)).toEqual([1, 5]);
  });
  it("paginates (1-based) and counts", async () => {
    const p1 = await queryShows(db, f(), "now", 1, { country: "US", limit: 3 });
    const p2 = await queryShows(db, f(), "now", 2, { country: "US", limit: 3 });
    const p3 = await queryShows(db, f(), "now", 3, { country: "US", limit: 3 });
    expect([p1.items.length, p2.items.length, p3.items.length]).toEqual([3, 3, 1]);
    expect([p1.hasMore, p2.hasMore, p3.hasMore]).toEqual([true, true, false]);
    expect(new Set([...p1.items, ...p2.items, ...p3.items].map((i) => i.tmdbId)).size).toBe(7);
    expect(await countShows(db, f(), "US")).toBe(7);
    expect(await countShows(db, f({ services: ["hulu"] }), "US")).toBe(2);
  });
});

describe("ShowItem", () => {
  it("has chips, years, scores (faded below the minimums), where to watch with TMDB watch-page links", async () => {
    const items = await getShowsByIds(db, [1, 2, 3, 4, 5], t, { country: "US" });
    const by = (id: number) => items.find((i) => i.tmdbId === id)!;
    expect(by(1)).toMatchObject({ name: "Show 1", chip: expect.stringMatching(/^S3 · /), recent: true, years: "2020–present", seasons: 3, sub: "3 seasons · Drama", soon: null });
    expect(by(2).chip).toMatch(/^S5 · /);
    expect(by(3)).toMatchObject({ chip: "S6 · 2019", years: "2012–2019", status: "Ended" });
    expect(by(1).tomatometer).toEqual({ value: 90, count: 100, faded: false });
    expect(by(3).tomatometer).toEqual({ value: 99, count: 5, faded: true });
    expect(by(4).tomatometer).toEqual({ value: null, count: null, faded: false });
    expect(by(5).where.map((g) => [g.type, g.services.map((x) => x.key)])).toEqual([["free", ["tubi"]], ["rent", ["apple-tv-store"]]]);
    expect(by(5).where[0].services[0]).toMatchObject({ url: "https://www.themoviedb.org/tv/5/watch?locale=US", direct: false, logoPath: "/t.png" });
    expect(by(2).genres).toEqual(["Drama", "Sci-Fi & Fantasy"]);
  });
  it("getShowsByIds keeps the order and skips unlisted ones unless asked", async () => {
    expect((await getShowsByIds(db, [3, 1, 6, 99], t, { country: "US" })).map((i) => i.tmdbId)).toEqual([3, 1]);
    expect((await getShowsByIds(db, [3, 6, 1], t, { country: "US", includeUnlisted: true })).map((i) => i.tmdbId)).toEqual([3, 6, 1]);
  });
});

describe("live-TV bundles", () => {
  it("are hidden from a show's logos when it is on a real service, kept when it is all there is, and not offered in the services strip", async () => {
    await db.insert(s.services).values([{ key: "philo", name: "Philo", sortOrder: 5 }, { key: "youtube-tv", name: "YouTube TV", sortOrder: 6 }]);
    await db.insert(s.providers).values([{ id: 2383, name: "Philo", logoPath: "/p.png", serviceKey: "philo" }, { id: 2528, name: "YouTube TV", logoPath: "/y.png", serviceKey: "youtube-tv" }]);
    await show(60, { providers: [[8, "flatrate"], [2383, "flatrate"]], latestSeasonNumber: 1, latestSeasonAirDate: day(-2000) });
    await show(61, { providers: [[2528, "flatrate"]], latestSeasonNumber: 1, latestSeasonAirDate: day(-2001) });
    const items = (await queryShows(db, f(), "now", 1, { country: "US", limit: 100 })).items;
    expect(items.find((i) => i.tmdbId === 60)!.where[0].services.map((x) => x.key)).toEqual(["netflix"]);
    expect(items.find((i) => i.tmdbId === 61)!.where[0].services.map((x) => x.key)).toEqual(["youtube-tv"]);
    expect((await getShowFilterOptions(db, "US", f(), "now")).services.map((x) => x.key)).not.toContain("philo");
    // the filter itself still works for them
    expect(await ids({ services: ["philo"] })).toEqual([60]);
    await db.delete(s.shows).where((await import("drizzle-orm")).inArray(s.shows.tmdbId, [60, 61]));
  });
});

describe("Coming soon", () => {
  it("lists announced season / series premieres within a year, soonest first; the 'out today' grace only while not on a service", async () => {
    expect(await ids({}, "soon")).toEqual([11, 9, 8]); // 11 "out" (3 days ago, not available), then 9 (day 10), 8 (day 40); 12's date came but it is on a service; 10 is 400 days away
  });
  it("items carry the soon info: chip, relative chip, week, kind", async () => {
    const items = (await queryShows(db, f(), "soon", 1, { country: "US", limit: 100 })).items;
    const by = (id: number) => items.find((i) => i.tmdbId === id)!.soon!;
    expect(by(9)).toMatchObject({ seasonNumber: 3, kind: "season", out: false });
    expect(by(9).relative).toMatch(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d+/);
    expect(by(9).chip).toMatch(/^S3 · /);
    expect(by(8)).toMatchObject({ seasonNumber: 1, kind: "series" });
    expect(by(11)).toMatchObject({ out: true, chip: expect.stringMatching(/^S1 · Out /) });
  });
  it("sorts: Most anticipated, Title A–Z, scores", async () => {
    expect(await ids({ sort: "popular" }, "soon")).toEqual([8, 9, 11]);
    expect((await ids({ sort: "tomatometer" }, "soon"))[0]).toBe(9);
    expect(await ids({ sort: "title" }, "soon")).toEqual([11, 8, 9]); // "show 11" < "show 8" < "show 9"
  });
  it("services: already on the service, or airing on that network; types don't apply", async () => {
    expect(await ids({ services: ["netflix"] }, "soon")).toEqual([8]); // 8 is a Netflix original (network); 12 is out of the list
    expect((await ids({ services: ["hulu"] }, "soon"))).toEqual([9]);
    expect((await ids({ types: ["rent"] }, "soon")).sort((a, b) => a - b)).toEqual([8, 9, 11]);
  });
  it("genres, minimum scores and language filters work here too", async () => {
    expect(await ids({ genres: [18] }, "soon")).toEqual([8]);
    expect(await ids({ minRt: 80, minCritics: 20 }, "soon")).toEqual([9]);
    expect(await countShows(db, f(), "US", "soon")).toBe(3);
  });
});

describe("filter options", () => {
  it("Now: services with counts of the other filters, genres, languages", async () => {
    const o = await getShowFilterOptions(db, "US", f(), "now");
    expect(o.services.map((x) => [x.key, x.matchCount])).toEqual([["netflix", 4], ["hulu", 2], ["tubi", 1], ["apple-tv-store", 1]]);
    expect(o.genres.map((g) => [g.name, g.showCount])).toEqual([["Comedy", 1], ["Drama", 3], ["Reality", 1], ["Sci-Fi & Fantasy", 1]]);
    expect(o.languages).toEqual([{ code: "en", count: 6 }, { code: "fr", count: 1 }]);
    const drama = await getShowFilterOptions(db, "US", f({ genres: [18] }), "now");
    expect(drama.services.map((x) => [x.key, x.matchCount])).toEqual([["netflix", 2], ["hulu", 1], ["tubi", 0], ["apple-tv-store", 0]]);
  });
  it("Coming soon: counts shows already on a service or on that network", async () => {
    const o = await getShowFilterOptions(db, "US", f(), "soon");
    expect(Object.fromEntries(o.services.map((x) => [x.key, x.matchCount]))).toMatchObject({ netflix: 1, hulu: 1 });
    expect(o.genres.map((g) => g.name)).toEqual(["Drama"]);
  });
});

describe("getSimilarShows", () => {
  it("TMDB recommendations first (only shows we list), then shared genres", async () => {
    await db.update(s.shows).set({ recommendedIds: [3, 6, 4, 999] }).where((await import("drizzle-orm")).eq(s.shows.tmdbId, 1));
    const sim = await getSimilarShows(db, 1, { minCritics: 0, minAudience: 0, minVotes: 0 }, "US", 4);
    // recommended & listed & available: 3, 4 (6 unlisted, 999 unknown); then genre sharers (Drama): 2
    expect(sim.map((i) => i.tmdbId).slice(0, 3)).toEqual([3, 4, 2]);
    expect(sim.every((i) => i.tmdbId !== 1)).toBe(true);
    expect(await getSimilarShows(db, 12345, t, "US")).toEqual([]);
  });
});

describe("getShowDetail", () => {
  it("returns the row with scores, availability, genres, run line, seasons", async () => {
    const d = (await getShowDetail(db, 9, t, "US", { fetchIfMissing: false }))!;
    expect(d).toMatchObject({ tmdbId: 9, name: "Show 9", isListed: true, isAvailable: true, latestSeason: { number: 2, airDate: day(-300) }, nextSeason: { number: 3, airDate: day(10) } });
    expect(d.runLine).toMatch(/^Season 3 premieres /);
    expect(d.where[0].services[0]).toMatchObject({ key: "hulu", direct: false });
    expect(d.tomatometer).toEqual({ value: 85, count: 40, faded: false });
    expect(d.imdb).toEqual({ value: null, count: null, faded: false });
    expect((await getShowDetail(db, 3, t, "US", { fetchIfMissing: false }))!.runLine).toMatch(/^Ended · Latest season Apr 1, 2019$/);
    expect((await getShowDetail(db, 424242, t, "US", { fetchIfMissing: false }))).toBeNull();
  });
  it("an unknown id is fetched from TMDB and stored (budgeted); a known id never calls TMDB", async () => {
    const ensure = vi.fn(async () => "missing" as const);
    vi.doMock("@/sync/tv-ondemand", () => ({ ensureShowBudgeted: ensure }));
    vi.resetModules();
    const mod = await import("./shows-query");
    expect(await mod.getShowDetail(db, 777, t, "US")).toBeNull();
    expect(ensure).toHaveBeenCalledTimes(1);
    expect((await mod.getShowDetail(db, 9, t, "US"))!.tmdbId).toBe(9);
    expect(ensure).toHaveBeenCalledTimes(1);
    vi.doUnmock("@/sync/tv-ondemand");
  });
  it("adult shows are not found", async () => {
    await show(50, { adult: true, isListed: false });
    expect(await getShowDetail(db, 50, t, "US", { fetchIfMissing: false })).toBeNull();
  });
});
