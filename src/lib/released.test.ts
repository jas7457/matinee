import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams, explicitParams, flattenParams, isDefaultValue, prefsFromParams, prefsToProfile, profileToPrefs, resolveDefaults } from "./defaults";
import { DEFAULT_RELEASED, FILTER_KEYS, formatReleased, parseFilters, parseReleased, releasedLabel, releasedPresets, resolveReleased, sameReleased } from "./movie-filters";
import { canonicalParams, matchesView, viewToUrlParams } from "./view-params";
import { settingsInput } from "./validation";

const range = (v: string | undefined, year = 2026) => resolveReleased(parseReleased(v), year);

describe("parseReleased", () => {
  it("no value = any year (the default): the whole catalog", () => {
    expect(DEFAULT_RELEASED).toBe("all");
    expect(parseReleased(undefined)).toEqual({ kind: "all" });
    expect(parseReleased("")).toEqual({ kind: "all" });
    expect(parseFilters({})).toMatchObject({ released: "all", releasedFrom: null, releasedTo: null });
  });
  it("reads the presets, open ranges, closed ranges and a single year", () => {
    expect(parseReleased("this-year")).toEqual({ kind: "this-year" });
    expect(parseReleased("last-5")).toEqual({ kind: "last-5" });
    expect(parseReleased("all")).toEqual({ kind: "all" });
    expect(parseReleased("2020-")).toEqual({ kind: "range", from: 2020, to: null });
    expect(parseReleased("2000-2010")).toEqual({ kind: "range", from: 2000, to: 2010 });
    expect(parseReleased("-2010")).toEqual({ kind: "range", from: 2000, to: 2010 });
    expect(parseReleased("2015")).toEqual({ kind: "range", from: 2015, to: 2015 });
    expect(parseFilters({ released: "2005-2012" })).toMatchObject({ released: "2005-2012", releasedFrom: 2005, releasedTo: 2012 });
  });
  it("clamps to the catalog, swaps a backwards range, and ignores junk", () => {
    expect(parseReleased("1960-")).toEqual({ kind: "range", from: 2000, to: null });
    expect(parseReleased("2012-2003")).toEqual({ kind: "range", from: 2003, to: 2012 });
    for (const bad of ["abc", "20-", "2020-2021-2022", "; drop table", "２０２０-", "This-Year", "last-4"]) expect(parseReleased(bad)).toEqual({ kind: "all" });
    expect(parseReleased(" 2020 ")).toEqual({ kind: "range", from: 2020, to: 2020 }); // trimmed
    expect(parseReleased("2000-2100")).toEqual({ kind: "range", from: 2000, to: null });
  });
  it("canonical form is stable", () => {
    for (const v of ["all", "this-year", "last-5", "2025-", "2000-2010", "2015", "2000-"]) expect(formatReleased(parseReleased(v))).toBe(v);
    expect(sameReleased("2025-", " 2025-")).toBe(true);
    expect(sameReleased("2000-", "2000-2100")).toBe(true);
    expect(sameReleased("2000-", "2025-")).toBe(false);
    expect(sameReleased(undefined, "all")).toBe(true);
  });
});

describe("the presets are computed at request time, never frozen", () => {
  it("This year = the current calendar year; Last 5 years = this year and the 4 before, through now", () => {
    expect(range("this-year", 2026)).toEqual({ from: 2026, to: 2026 });
    expect(range("this-year", 2027)).toEqual({ from: 2027, to: 2027 }); // rolls over on Jan 1
    expect(range("last-5", 2026)).toEqual({ from: 2022, to: null });
    expect(range("last-5", 2027)).toEqual({ from: 2023, to: null });
    expect(range("all", 2026)).toEqual({ from: null, to: null });
    expect(range("2000-2010", 2030)).toEqual({ from: 2000, to: 2010 });
    expect(parseFilters({ released: "this-year" }, "home", 2031)).toMatchObject({ released: "this-year", releasedFrom: 2031, releasedTo: 2031 });
    expect(parseFilters({ released: "last-5" }, "home", 2031)).toMatchObject({ releasedFrom: 2027, releasedTo: null });
  });
  it("the pill's presets say which years they mean", () => {
    expect(releasedPresets(2026).map((p) => [p.label, p.value, p.hint])).toEqual([
      ["This year", "this-year", "2026"],
      ["Last 5 years", "last-5", "2022–2026"],
    ]);
  });
  it("labels", () => {
    expect(releasedLabel(parseReleased(undefined))).toBe("Any year");
    expect(releasedLabel(parseReleased("this-year"))).toBe("This year");
    expect(releasedLabel(parseReleased("last-5"))).toBe("Last 5 years");
    expect(releasedLabel(parseReleased("2000-2010"))).toBe("2000–2010");
    expect(releasedLabel(parseReleased("2015"))).toBe("2015");
    expect(releasedLabel(parseReleased("2018-"))).toBe("2018 & later");
  });
});

describe("Released in the URL and in my defaults", () => {
  it("is a filter key and a pref", () => {
    expect(FILTER_KEYS).toContain("released");
  });
  it("defaults never leak into the URL", () => {
    // The built-in default (any year) is left out…
    expect(applyChanges({}, {}, { released: "all" })).toEqual({});
    // …a change is written, presets as presets…
    expect(applyChanges({}, {}, { released: "this-year" })).toEqual({ released: "this-year" });
    expect(applyChanges({}, {}, { released: "2000-2010" })).toEqual({ released: "2000-2010" });
    // …and with "last-5" as MY default, choosing it writes nothing, while going back to any year is an explicit change.
    expect(applyChanges({}, { released: "last-5" }, { released: "last-5" })).toEqual({});
    expect(applyChanges({}, { released: "last-5" }, { released: "all" })).toEqual({ released: "all" });
    expect(applyChanges({ released: "2010-2015" }, { released: "last-5" }, { released: null })).toEqual({});
  });
  it("URL on top of my defaults on top of the built-in", () => {
    expect(parseFilters(effectiveParams({}, {}))).toMatchObject({ released: "all", releasedFrom: null });
    expect(parseFilters(effectiveParams({ released: "this-year" }, {}), "home", 2026)).toMatchObject({ released: "this-year", releasedFrom: 2026, releasedTo: 2026 });
    expect(parseFilters(effectiveParams({ released: "last-5" }, flattenParams({ released: "2010-2015" })))).toMatchObject({ releasedFrom: 2010, releasedTo: 2015 });
  });
  it("an old shared link that equals my default isn't a change (no Reset)", () => {
    expect(explicitParams({ released: "all" }, {})).toEqual({});
    expect(explicitParams({ released: "2000-" }, {})).toEqual({ released: "2000-" });
    expect(isDefaultValue("released", " last-5", { released: "last-5" })).toBe(true);
    expect(isDefaultValue("released", "all", { released: "last-5" })).toBe(false);
  });
  it("Save as default keeps a non-built-in range, and the built-in one saves nothing", () => {
    expect(prefsFromParams({ released: "this-year", lang: "en" })).toEqual({ released: "this-year" });
    expect(prefsFromParams({ released: "all" })).toEqual({});
  });
  it("round-trips through the profile; the built-in range is stored as 'not set'", () => {
    expect(prefsToProfile({ released: "this-year" }).released).toBe("this-year"); // the preset itself, not frozen years
    expect(prefsToProfile({ released: "2000-" }).released).toBe("2000-");
    expect(prefsToProfile({ released: "all" }).released).toBeNull();
    expect(prefsToProfile({ released: "junk" }).released).toBeNull();
    expect(profileToPrefs(prefsToProfile({ released: "2010-2020" }))).toEqual({ released: "2010-2020" });
    const empty = { services: null, languages: null, minCritics: null, minAudience: null, minVotes: null };
    expect(resolveDefaults({ ...empty, released: "2000-" }, { lang: "fr" })).toEqual({ released: "2000-" }); // a profile with only Released counts
    expect(resolveDefaults({ ...empty, released: null }, { lang: "fr" })).toEqual({ lang: "fr" });
  });
});

describe("Released in saved views", () => {
  it("is part of a Now view, always written out", () => {
    expect(canonicalParams({ services: "netflix" }, "home").released).toBe("all");
    expect(canonicalParams({ services: "netflix", released: "2000-", rt: "90" }, "home")).toMatchObject({ services: "netflix", released: "2000-", rt: "90" });
    // presets are stored as presets, so "This year" keeps rolling over
    expect(canonicalParams({ released: "this-year" }, "home").released).toBe("this-year");
    expect(canonicalParams({ released: "last-5" }, "home").released).toBe("last-5");
  });
  it("is not part of Coming soon or In Theaters views", () => {
    expect(canonicalParams({ released: "2000-", when: "soon" }, "home")).not.toHaveProperty("released");
    expect(canonicalParams({ released: "2000-" }, "theaters")).not.toHaveProperty("released");
  });
  it("applying a view sets its years on top of my defaults, and back to default when it has the built-in", () => {
    const view = canonicalParams({ released: "this-year", services: "netflix", rt: "90" }, "home");
    expect(viewToUrlParams(view, {}, "home")).toMatchObject({ released: "this-year", services: "netflix", rt: "90" });
    const builtin = canonicalParams({ services: "netflix" }, "home");
    expect(viewToUrlParams(builtin, {}, "home")).not.toHaveProperty("released");
    // With my default = last 5 years, an any-year view needs it in the URL and a last-5 view needs nothing
    expect(viewToUrlParams(builtin, { released: "last-5" }, "home")).toMatchObject({ released: "all" });
    expect(viewToUrlParams(canonicalParams({ released: "last-5" }, "home"), { released: "last-5" }, "home")).not.toHaveProperty("released");
  });
  it("matches a view only when the years agree", () => {
    const view = canonicalParams({ released: "2000-", rt: "90" }, "home");
    expect(matchesView({ released: "2000-", rt: "90" }, view, "home")).toBe(true);
    expect(matchesView({ rt: "90" }, view, "home")).toBe(false); // any year ≠ since 2000
    expect(matchesView({ released: "2000-2100", rt: "90" }, view, "home")).toBe(true);
  });
});

describe("Settings validation", () => {
  const ok = { services: [], languages: ["en"], minCritics: 20, minAudience: 500, minVotes: 1000 };
  it("accepts year ranges, omitted = unchanged", () => {
    for (const released of ["all", "this-year", "last-5", "2025-", "2000-", "2000-2010", "2015", "-2010"]) expect(settingsInput.safeParse({ ...ok, released }).success).toBe(true);
    expect(settingsInput.parse(ok).released).toBeUndefined();
  });
  it("rejects anything else", () => {
    for (const released of ["", "abc", "2000-2010-2020", "20000-", "<script>", "2000 - 2010", "last-6", "THIS-YEAR"]) expect(settingsInput.safeParse({ ...ok, released }).success).toBe(false);
  });
});
