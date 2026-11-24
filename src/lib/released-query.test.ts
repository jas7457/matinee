import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { parseFilters, type MovieFilters } from "./movie-filters";
import { countMovies, getFilterOptions, queryMovies } from "./movies-query";
import { homeChipLabel } from "./format";

const db = drizzle("memory://", { schema: s });
const ids = async (raw: Record<string, string> = {}, o: Partial<MovieFilters> = {}) =>
  (await queryMovies(db, { ...parseFilters(raw, "home", 2026), ...o }, { limit: 100 })).items.map((m) => m.tmdbId);

async function movie(id: number, first: string, o: { home?: string; theatrical?: string; listed?: boolean; lang?: string; rt?: number; offers?: [number, s.AvailabilityType][]; genres?: number[] } = {}) {
  await db.insert(s.movies).values({
    tmdbId: id, title: `Movie ${id}`, sortTitle: `movie ${id}`, firstUsReleaseDate: first, usTheatricalDate: o.theatrical ?? first,
    homeReleaseDate: o.home ?? first, isListed: o.listed ?? true, isAvailable: true, originalLanguage: o.lang ?? "en",
  });
  if (o.rt !== undefined) await db.insert(s.ratings).values({ movieId: id, rtCritic: o.rt, rtCriticCount: 100 });
  for (const [p, t] of o.offers ?? [[1, "flatrate"]]) await db.insert(s.availability).values({ movieId: id, providerId: p, type: t });
  for (const g of o.genres ?? []) await db.insert(s.movieGenres).values({ movieId: id, genreId: g });
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await db.insert(s.genres).values([{ id: 1, name: "Horror" }]);
  await db.insert(s.services).values([{ key: "netflix", name: "Netflix" }, { key: "hulu", name: "Hulu" }]);
  await db.insert(s.providers).values([{ id: 1, name: "Netflix", serviceKey: "netflix" }, { id: 2, name: "Hulu", serviceKey: "hulu" }]);
  await movie(1, "2026-03-01", { rt: 70 }); // new
  await movie(2, "2025-01-01", { rt: 95 }); // first day of the default range
  await movie(3, "2024-12-31", { rt: 92, home: "2025-02-01" }); // theatrical 2024, home 2025: a 2024 movie
  await movie(4, "2019-06-14", { rt: 91 });
  await movie(5, "2010-07-16", { rt: 87, genres: [1], offers: [[2, "flatrate"]] });
  await movie(6, "2000-01-01", { rt: 96 }); // first day of the catalog
  await movie(7, "2012-05-05", { listed: false, rt: 99 }); // below its era's bar: never shown
  await movie(8, "2008-08-08", { lang: "fr", rt: 93 });
});

describe("Released filter", () => {
  it("the default (no param) is any year: the whole catalog, newest home release first", async () => {
    expect(await ids()).toEqual([1, 3, 2, 4, 5, 6]);
    expect(await countMovies(db, parseFilters({}))).toBe(6);
  });
  it("This year and Last 5 years are computed from the current year", async () => {
    expect(await ids({ released: "this-year" })).toEqual([1]);
    expect(await ids({ released: "last-5" })).toEqual([1, 3, 2]); // 2022 → now
    // next January the same links mean next year's window
    const next = (await queryMovies(db, parseFilters({ released: "this-year" }, "home", 2025), { limit: 100 })).items.map((m) => m.tmdbId);
    expect(next).toEqual([2]);
  });
  it("custom ranges are by first US release year, not home date (a 2024 film that came home in 2025 is a 2024 film)", async () => {
    expect(await ids({ released: "2025-" })).toEqual([1, 2]);
    expect(await ids({ released: "2025-" })).not.toContain(3);
    expect(await ids({ released: "2000-" })).toEqual([1, 3, 2, 4, 5, 6]);
    expect((await ids({ released: "2000-", lang: "all" })).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 8]);
    expect(await ids({ released: "2000-2010" })).toEqual([5, 6]);
    expect(await ids({ released: "2010-2019" })).toEqual([4, 5]);
    expect(await ids({ released: "2019" })).toEqual([4]);
    expect(await ids({ released: "2024" })).toEqual([3]);
  });
  it("junk falls back to the default (any year)", async () => {
    expect(await ids({ released: "everything" })).toEqual([1, 3, 2, 4, 5, 6]);
  });
  it("the New this week rail is new releases only, and the grid under it keeps everything else", async () => {
    // A 2010 film with a (bad / fresh) recent home date must not show in the rail.
    await db.update(s.movies).set({ homeReleaseDate: "2026-11-20" }).where(eq(s.movies.tmdbId, 5));
    const f = parseFilters({}, "home", 2026);
    const rail = (await queryMovies(db, f, { homeSince: "2026-11-17", limit: 100 })).items.map((m) => m.tmdbId);
    const grid = (await queryMovies(db, f, { homeBefore: "2026-11-17", limit: 100 })).items.map((m) => m.tmdbId);
    expect(rail).toEqual([]);
    expect(grid).toContain(5);
    // A new release with a recent home date is in the rail, not the grid.
    await db.update(s.movies).set({ homeReleaseDate: "2026-11-20" }).where(eq(s.movies.tmdbId, 1));
    expect((await queryMovies(db, f, { homeSince: "2026-11-17", limit: 100 })).items.map((m) => m.tmdbId)).toEqual([1]);
    expect((await queryMovies(db, f, { homeBefore: "2026-11-17", limit: 100 })).items.map((m) => m.tmdbId)).not.toContain(1);
    await db.update(s.movies).set({ homeReleaseDate: "2010-07-16" }).where(eq(s.movies.tmdbId, 5));
    await db.update(s.movies).set({ homeReleaseDate: "2026-03-01" }).where(eq(s.movies.tmdbId, 1));
  });
  it("sorts work across the bigger set: 'Since 2000 · Netflix · Tomatometer 90+'", async () => {
    const opts = { released: "2000-", sort: "tomatometer", services: "netflix", rt: "90" };
    expect(await ids(opts)).toEqual([6, 2, 3, 4]);
    expect(await ids({ ...opts, services: "hulu", rt: "80" })).toEqual([5]); // 2010 horror on Hulu
    expect(await ids({ ...opts, services: "netflix,hulu", rt: "90" })).toEqual([6, 2, 3, 4]);
    expect(await ids({ released: "2000-", sort: "title" })).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("pages through the bigger set without gaps or repeats", async () => {
    const p1 = await queryMovies(db, parseFilters({ released: "2000-" }), { limit: 3 });
    const p2 = await queryMovies(db, parseFilters({ released: "2000-" }), { limit: 3, offset: 3 });
    expect(p1.hasMore).toBe(true);
    expect([...p1.items, ...p2.items].map((m) => m.tmdbId))  .toEqual([1, 3, 2, 4, 5, 6]);
  });
  it("counts, service counts and genres follow the range", async () => {
    expect(await countMovies(db, parseFilters({ released: "2000-" }))).toBe(6);
    expect(await countMovies(db, parseFilters({ released: "2025-" }))).toBe(2);
    const all = await getFilterOptions(db, parseFilters({}, "home", 2026));
    const recent = await getFilterOptions(db, parseFilters({ released: "2025-" }, "home", 2026));
    // Service tiles don't come and go with the range, their counts do.
    expect(recent.services.map((x) => x.key).sort()).toEqual(["hulu", "netflix"]);
    expect(recent.services.find((x) => x.key === "netflix")!.matchCount).toBe(2);
    expect(all.services.find((x) => x.key === "netflix")!.matchCount).toBe(5);
    expect(recent.genres).toEqual([]);
    expect(all.genres.map((g) => g.name)).toEqual(["Horror"]);
  });
  it("doesn't touch In Theaters or Coming soon", async () => {
    await db.update(s.movies).set({ inTheaters: true }).where(undefined as never);
    const th = await queryMovies(db, parseFilters({ released: "2025-" }, "theaters"), { scope: "theaters", limit: 100 });
    expect(th.items.length).toBe(7); // every flagged English movie, whatever its year (the flag is the new-release rule there)
    await db.update(s.movies).set({ inTheaters: false }).where(undefined as never);
  });
});

describe("older films show their year on the card", () => {
  const today = "2026-11-23";
  it("2024 and earlier: the release year; 2025 and 2026 keep their dates", async () => {
    expect(homeChipLabel("2010-11-02", "2010-07-16", today)).toBe("2010");
    expect(homeChipLabel("2024-12-02", "2024-09-01", today)).toBe("2024");
    expect(homeChipLabel("2010-11-02", null, today)).toBe("2010");
    expect(homeChipLabel("2025-03-02", "2025-01-01", today)).toBe("Mar 2, 2025");
    expect(homeChipLabel("2026-11-20", null, today)).toBe("3 days ago");
    expect(homeChipLabel(null, null, today)).toBe("Date TBA");
  });
  it("the card data carries it", async () => {
    const page = await queryMovies(db, parseFilters({ released: "2000-" }), { limit: 100 });
    const label = (id: number) => page.items.find((m) => m.tmdbId === id)!.homeLabel;
    expect(label(5)).toBe("2010");
    expect(label(6)).toBe("2000");
    expect(label(4)).toBe("2019");
  });
});
