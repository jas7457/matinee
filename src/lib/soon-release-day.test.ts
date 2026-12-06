import { beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { SYNC_CONFIG } from "@/sync/config";
import { addDays, todayUS } from "./format";
import { DEFAULT_FILTERS, type MovieFilters } from "./movie-filters";
import { countMovies, getFilterOptions, getMovieDetail, queryMovies } from "./movies-query";

// Release-day gap: an announced date that is today / past but the movie hasn't arrived yet stays in Coming soon ("Out today").
const db = drizzle("memory://", { schema: s });
const today = todayUS();
const day = (n: number) => addDays(today, n);
const grace = SYNC_CONFIG.upcoming.arrivalGraceDays;
const f = (o: Partial<MovieFilters> = {}): MovieFilters => ({ ...DEFAULT_FILTERS, languages: [], when: "soon", ...o });
const theaters = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { country: "US", scope: "theaters", limit: 100 })).items;
const home = async (o: Partial<MovieFilters> = {}) => (await queryMovies(db, f(o), { country: "US", scope: "home", limit: 100 })).items;
const ids = (items: { tmdbId: number }[]) => items.map((m) => m.tmdbId);
const movie = (id: number, o: Partial<typeof s.movies.$inferInsert> = {}) =>
  db.insert(s.movies).values({ tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, originalLanguage: "en", tmdbPopularity: 1, ...o });

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix", sortOrder: 1 }]);
  // In Theaters: 1 opens tomorrow, 2 opens today (not flagged yet), 3 opened 3 days ago (not flagged), 4 opened today and IS flagged (it is in Now),
  // 5 opened a week ago (last day of the grace period), 6 opened 8 days ago (grace over)
  await movie(1, { upcomingTheatricalDate: day(1) });
  await movie(2, { upcomingTheatricalDate: day(0), tmdbPopularity: 9 });
  await movie(3, { upcomingTheatricalDate: day(-3), tmdbPopularity: 8 });
  await movie(4, { upcomingTheatricalDate: day(0), inTheaters: true });
  await movie(5, { upcomingTheatricalDate: day(-grace), tmdbPopularity: 7 });
  await movie(6, { upcomingTheatricalDate: day(-grace - 1) });
  // At Home: 11 digital tomorrow, 12 digital today and not on a service (the Samurai and the Prisoner), 13 digital 3 days ago, not on a service,
  // 14 digital today but already available (rent / buy: arrived), 15 a Netflix premiere 2 days ago of a movie not on any service yet,
  // 16 date 8 days ago (grace over), 17 a Japanese movie out today (Language: Any), 18 a Netflix premiere in 2 days of a movie already at home
  // elsewhere (The Super Mario Galaxy Movie: digital in May, Netflix in Nov): not coming soon, it's in Now
  await movie(11, { upcomingHomeDate: day(1), tmdbPopularity: 3 });
  await movie(12, { upcomingHomeDate: day(0), tmdbPopularity: 5.4, originalLanguage: "ja", usTheatricalDate: day(-120), mdblistDigitalDate: null });
  await movie(13, { upcomingHomeDate: day(-3), tmdbPopularity: 4 });
  await movie(14, { upcomingHomeDate: day(0), isAvailable: true });
  await movie(15, { upcomingHomeDate: day(-2), upcomingHomeService: "netflix" });
  await movie(18, { upcomingHomeDate: day(2), upcomingHomeService: "netflix", isAvailable: true, homeReleaseDate: day(-190), tmdbPopularity: 30 });
  await movie(16, { upcomingHomeDate: day(-grace - 1) });
});

describe("In Theaters → Coming soon: release-day gap", () => {
  it("keeps a movie whose opening day came but isn't in theaters yet, for the grace period; it leaves when flagged or after the grace period", async () => {
    // Soonest first: the ones already out first (oldest date first), then upcoming.
    expect(ids(await theaters())).toEqual([5, 3, 2, 1]);
  });
  it("labels them Out today / Out Nov 24 and groups them as Out now at the top", async () => {
    const items = await theaters();
    const by = (id: number) => items.find((m) => m.tmdbId === id)!.soon!;
    expect(by(2)).toMatchObject({ kind: "theaters", out: true, chip: "Out today", outText: "Out today" });
    expect(by(3)).toMatchObject({  out: true, chip: expect.stringMatching(/^Out [A-Z][a-z]{2} \d+$/), outText: expect.stringMatching(/^Out .* · arriving in theaters$/) });
    expect(by(1)).toMatchObject({ out: false, outText: null, chip: "Tomorrow" });
    expect(items.map((m) => m.soon!.out)).toEqual([true, true, true, false]); // one run at the top
  });
  it("counts and the other sorts include them; Most anticipated is by popularity", async () => {
    expect(await countMovies(db, f(), "US", "theaters")).toBe(4);
    expect(ids(await theaters({ sort: "popular" }))).toEqual([2, 3, 5, 1]);
    const o = await getFilterOptions(db, "US", f(), "theaters");
    expect(o.languages.map((l) => [l.code, l.count])).toEqual([["en", 4]]);
  });
  it("the Now view is untouched", async () => {
    const now = await queryMovies(db, { ...f({ minCritics: 0, minAudience: 0, minVotes: 0 }), when: "now" }, { country: "US", scope: "theaters", limit: 100 });
    expect(ids(now.items)).toEqual([4]);
  });
});

describe("At Home → Coming soon: release-day gap", () => {
  it("keeps a movie whose home date came but isn't on a service yet; not one that arrived or whose grace is over", async () => {
    expect(ids(await home())).toEqual([13, 15, 12, 11]);
  });
  it("a streaming premiere of a movie already at home elsewhere is not coming soon (the first home date counts)", async () => {
    expect(ids(await home({ languages: [] }))).not.toContain(18);
    expect(ids(await home({ services: ["netflix"] }))).not.toContain(18);
  });
  it("The Samurai and the Prisoner (Japanese, digital today) shows as Out today with Language: Any, and not with English only", async () => {
    const any = await home({ languages: [] });
    expect(any.find((m) => m.tmdbId === 12)!.soon).toMatchObject({ kind: "home", out: true, chip: "Out today", outText: "Out today", service: null });
    expect(ids(await home({ languages: ["en"] }))).not.toContain(12);
    expect(ids(await home({ languages: ["ja"] }))).toEqual([12]);
  });
  it("a past day reads 'Out Nov 21 · arriving on services'; a streaming premiere keeps its service", async () => {
    const items = await home();
    expect(items.find((m) => m.tmdbId === 13)!.soon!.outText).toMatch(/^Out [A-Z][a-z]{2} \d+ · arriving on services$/);
    expect(items.find((m) => m.tmdbId === 15)!.soon).toMatchObject({ out: true, service: { key: "netflix", name: "Netflix" } });
  });
  it("sorts and counts; services / how-you-watch filters apply as before", async () => {
    expect(await countMovies(db, f(), "US", "home")).toBe(4);
    expect(ids(await home({ sort: "popular" }))).toEqual([12, 13, 11, 15]);
    expect(ids(await home({ services: ["netflix"] }))).toEqual([13, 15, 12, 11]); // plain digital shows for everyone
    expect(ids(await home({ types: ["subscription"] }))).toEqual([15]);
    expect(ids(await home({ types: ["rent"] }))).toEqual([13, 12, 11]);
  });
  it("the movie page exposes the stored date (the status line words it)", async () => {
    const d = await getMovieDetail(db, 12, { minCritics: 0, minAudience: 0, minVotes: 0 }, "US");
    expect(d!.upcomingHome).toEqual({ date: day(0), serviceName: null, fallback: false });
  });
});
