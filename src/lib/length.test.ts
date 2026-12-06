import { beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as s from "@/db/schema";
import { applyChanges, explicitParams, prefsFromParams } from "./defaults";
import { FILTER_KEYS, lengthLabel, LENGTH_PRESETS, parseFilters, parseLen } from "./movie-filters";
import { countMovies, getFilterOptions, queryMovies } from "./movies-query";
import { canonicalParams, matchesView, viewToUrlParams } from "./view-params";
import { switchWhen } from "./when";
import { todayUS, addDays } from "./format";

describe("parseLen", () => {
  it("minutes in range, anything else is no limit", () => {
    expect(parseLen("105")).toBe(105);
    expect(parseLen(" 90 ")).toBe(90);
    expect(parseLen("30")).toBe(30);
    expect(parseLen("600")).toBe(600);
    for (const bad of [undefined, "", "29", "601", "-5", "1.5", "abc", "105min", "1e2", "0105x", "9999"]) expect(parseLen(bad)).toBeNull();
    expect(parseFilters({}).maxLen).toBeNull();
    expect(parseFilters({ len: "105" }).maxLen).toBe(105);
    expect(parseFilters({ len: "x" }, "theaters").maxLen).toBeNull();
  });
  it("is a filter key but never a default", () => {
    expect(FILTER_KEYS).toContain("len");
    expect(applyChanges({}, {}, { len: "105" })).toEqual({ len: "105" });
    expect(applyChanges({ len: "105" }, {}, { len: null })).toEqual({});
    expect(explicitParams({ len: "105" }, {})).toEqual({ len: "105" });
    expect(prefsFromParams({ len: "105", lang: "fr" })).toEqual({ lang: "fr" });
  });
  it("labels", () => {
    expect(LENGTH_PRESETS.map(lengthLabel)).toEqual(["Under 90 min", "Under 1h 45", "Under 2h", "Under 2h 30"]);
    expect(lengthLabel(75)).toBe("Under 75 min");
    expect(lengthLabel(100)).toBe("Under 1h 40");
    expect(lengthLabel(45)).toBe("Under 45 min");
    expect(lengthLabel(180)).toBe("Under 3h");
  });
});

describe("Length in saved views", () => {
  it("is part of Now and Coming soon views on both pages, written only when set", () => {
    for (const scope of ["home", "theaters"] as const) {
      expect(canonicalParams({ len: "105" }, scope).len).toBe("105");
      expect(canonicalParams({ len: "105", when: "soon" }, scope)).toMatchObject({ len: "105", when: "soon" });
      expect(canonicalParams({ len: "junk" }, scope)).not.toHaveProperty("len");
      expect(canonicalParams({}, scope)).not.toHaveProperty("len");
    }
  });
  it("applies on top of my defaults and matches only when the length agrees", () => {
    const view = canonicalParams({ len: "105", rt: "80" }, "home");
    expect(viewToUrlParams(view, {}, "home")).toMatchObject({ len: "105", rt: "80" });
    expect(viewToUrlParams(canonicalParams({ rt: "80" }, "home"), {}, "home")).not.toHaveProperty("len"); // clears a previous length
    expect(matchesView({ len: "105", rt: "80" }, view, "home")).toBe(true);
    expect(matchesView({ rt: "80" }, view, "home")).toBe(false);
    expect(matchesView({ len: "120", rt: "80" }, view, "home")).toBe(false);
  });
  it("survives switching between Now and Coming soon", () => {
    expect(switchWhen({ len: "105" }, "soon", "home")).toEqual({ len: "105", when: "soon" });
    expect(switchWhen({ len: "105", when: "soon" }, "now", "theaters")).toEqual({ len: "105" });
  });
});

describe("Length in the queries", () => {
  // These movies have no ratings: review-count minimums at "Any" so none is hidden for having few reviews.
  const ANY = { critics: "0", audience: "0", votes: "0" };
  const db = drizzle("memory://", { schema: s });
  const today = todayUS();
  const ids = async (raw: Record<string, string>, scope: "home" | "theaters" = "home") =>
    (await queryMovies(db, parseFilters({ ...ANY, ...raw }, scope), { country: "US", scope, limit: 100 })).items.map((m) => m.tmdbId).sort((a, b) => a - b);

  beforeAll(async () => {
    await migrate(db as never, { migrationsFolder: "./drizzle" });
    const base = { sortTitle: "x", isListed: true, isAvailable: true, originalLanguage: "en", firstUsReleaseDate: "2026-01-01", homeReleaseDate: "2026-02-01", inTheaters: true, usTheatricalDate: "2026-01-01" };
    const soon = { upcomingHomeDate: addDays(today, 10), upcomingTheatricalDate: addDays(today, 10), tmdbPopularity: 50 };
    await db.insert(s.movies).values([
      { tmdbId: 1, title: "Short 80", runtime: 80, ...base, ...soon },
      { tmdbId: 2, title: "Exactly 105", runtime: 105, ...base, ...soon },
      { tmdbId: 3, title: "Long 150", runtime: 150, ...base, ...soon },
      { tmdbId: 4, title: "Unknown", runtime: null, ...base, ...soon },
      // At Home → Coming soon only lists movies not at home anywhere yet
      ...[80, 105, 150, null].map((runtime, i) => ({ tmdbId: 11 + i, title: `Soon ${runtime}`, runtime, sortTitle: "x", originalLanguage: "en", upcomingHomeDate: addDays(today, 10), tmdbPopularity: 50 })),
    ]);
  });

  it("no length: everything, including an unknown runtime", async () => {
    expect(await ids({})).toEqual([1, 2, 3, 4]);
  });
  it("a maximum includes the limit itself and leaves out longer and unknown runtimes", async () => {
    expect(await ids({ len: "105" })).toEqual([1, 2]);
    expect(await ids({ len: "104" })).toEqual([1]);
    expect(await ids({ len: "150" })).toEqual([1, 2, 3]);
    expect(await ids({ len: "bogus" })).toEqual([1, 2, 3, 4]); // junk = no filter
    expect(await countMovies(db, parseFilters({ ...ANY, len: "105" }), "US")).toBe(2);
  });
  it("works on In Theaters", async () => {
    expect(await ids({ len: "105" }, "theaters")).toEqual([1, 2]);
    expect(await ids({}, "theaters")).toEqual([1, 2, 3, 4]);
  });
  it("works on Coming soon, At Home and In Theaters", async () => {
    expect(await ids({ when: "soon", len: "105" }, "home")).toEqual([11, 12]);
    expect(await ids({ when: "soon", len: "105" }, "theaters")).toEqual([1, 2]);
    expect(await ids({ when: "soon" }, "home")).toEqual([11, 12, 13, 14]);
  });
  it("service counts follow the length", async () => {
    await db.insert(s.services).values({ key: "netflix", name: "Netflix" });
    await db.insert(s.providers).values({ id: 1, name: "Netflix", serviceKey: "netflix" });
    await db.insert(s.availability).values([1, 2, 3, 4].map((id) => ({ movieId: id, providerId: 1, type: "flatrate" as const })));
    const all = await getFilterOptions(db, "US", parseFilters(ANY));
    const short = await getFilterOptions(db, "US", parseFilters({ ...ANY, len: "105" }));
    expect(all.services[0].matchCount).toBe(4);
    expect(short.services[0].matchCount).toBe(2);
  });
});
