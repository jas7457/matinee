import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams, explicitParams, flattenParams, isDefaultValue, prefsFromParams, prefsToProfile, profileToPrefs, resolveDefaults } from "./defaults";
import { FILTER_KEYS, formatReleased, parseFilters, parseReleased, releasedLabel, releasedPresets, sameReleased } from "./movie-filters";
import { canonicalParams, matchesView, viewToUrlParams } from "./view-params";
import { settingsInput } from "./validation";

describe("parseReleased", () => {
  it("no value = 2025 and later (the default)", () => {
    expect(parseReleased(undefined)).toEqual({ from: 2025, to: null });
    expect(parseReleased("")).toEqual({ from: 2025, to: null });
    expect(parseFilters({})).toMatchObject({ releasedFrom: 2025, releasedTo: null });
  });
  it("reads open ranges, closed ranges and a single year", () => {
    expect(parseReleased("2020-")).toEqual({ from: 2020, to: null });
    expect(parseReleased("2000-2010")).toEqual({ from: 2000, to: 2010 });
    expect(parseReleased("-2010")).toEqual({ from: 2000, to: 2010 });
    expect(parseReleased("2015")).toEqual({ from: 2015, to: 2015 });
    expect(parseFilters({ released: "2005-2012" })).toMatchObject({ releasedFrom: 2005, releasedTo: 2012 });
  });
  it("clamps to the catalog, swaps a backwards range, and ignores junk", () => {
    expect(parseReleased("1960-")).toEqual({ from: 2000, to: null });
    expect(parseReleased("2012-2003")).toEqual({ from: 2003, to: 2012 });
    for (const bad of ["abc", "20-", "2020-2021-2022", "; drop table", "２０２０-"]) expect(parseReleased(bad)).toEqual({ from: 2025, to: null });
    expect(parseReleased(" 2020 ")).toEqual({ from: 2020, to: 2020 }); // trimmed
  });
  it("canonical form is stable", () => {
    expect(formatReleased({ from: 2025, to: null })).toBe("2025-");
    expect(formatReleased({ from: 2000, to: 2010 })).toBe("2000-2010");
    expect(formatReleased({ from: 2015, to: 2015 })).toBe("2015");
    for (const v of ["2025-", "2000-2010", "2015", "2000-"]) expect(formatReleased(parseReleased(v))).toBe(v);
    expect(sameReleased("2025-", " 2025-")).toBe(true);
    expect(sameReleased("2000-", "2000-2100")).toBe(true);
    expect(sameReleased("2000-", "2025-")).toBe(false);
  });
});

describe("presets and labels", () => {
  it("2025 and later / last 5 years / since 2000", () => {
    expect(releasedPresets(2026).map((p) => [p.label, p.value])).toEqual([
      ["2025 and later", "2025-"],
      ["Last 5 years", "2022-"],
      ["Since 2000", "2000-"],
    ]);
  });
  it("names the choice on the pill", () => {
    expect(releasedLabel(parseReleased(undefined), 2026)).toBe("2025 & later");
    expect(releasedLabel(parseReleased("2022-"), 2026)).toBe("Last 5 years");
    expect(releasedLabel(parseReleased("2000-"), 2026)).toBe("Since 2000");
    expect(releasedLabel(parseReleased("2000-2010"), 2026)).toBe("2000–2010");
    expect(releasedLabel(parseReleased("2015"), 2026)).toBe("2015");
    expect(releasedLabel(parseReleased("2018-"), 2026)).toBe("2018 & later");
  });
});

describe("Released in the URL and in my defaults", () => {
  it("is a filter key and a pref", () => {
    expect(FILTER_KEYS).toContain("released");
  });
  it("defaults never leak into the URL", () => {
    // The built-in default is left out…
    expect(applyChanges({}, {}, { released: "2025-" })).toEqual({});
    // …a change is written…
    expect(applyChanges({}, {}, { released: "2000-" })).toEqual({ released: "2000-" });
    // …and with "2000-" as MY default, choosing it writes nothing, while going back to 2025+ is an explicit change.
    expect(applyChanges({}, { released: "2000-" }, { released: "2000-" })).toEqual({});
    expect(applyChanges({}, { released: "2000-" }, { released: "2025-" })).toEqual({ released: "2025-" });
    expect(applyChanges({ released: "2010-2015" }, { released: "2000-" }, { released: null })).toEqual({});
  });
  it("URL on top of my defaults on top of the built-in", () => {
    expect(parseFilters(effectiveParams({}, {}))).toMatchObject({ releasedFrom: 2025 });
    expect(parseFilters(effectiveParams({ released: "2000-" }, {}))).toMatchObject({ releasedFrom: 2000, releasedTo: null });
    expect(parseFilters(effectiveParams({ released: "2000-" }, flattenParams({ released: "2010-2015" })))).toMatchObject({ releasedFrom: 2010, releasedTo: 2015 });
  });
  it("an old shared link that equals my default isn't a change (no Reset)", () => {
    expect(explicitParams({ released: "2025-" }, {})).toEqual({});
    expect(explicitParams({ released: "2000-" }, {})).toEqual({ released: "2000-" });
    expect(isDefaultValue("released", " 2000-", { released: "2000-" })).toBe(true);
  });
  it("Save as default keeps a non-built-in range, and the built-in one saves nothing", () => {
    expect(prefsFromParams({ released: "2000-", lang: "en" })).toEqual({ released: "2000-" });
    expect(prefsFromParams({ released: "2025-" })).toEqual({});
  });
  it("round-trips through the profile; the built-in range is stored as 'not set'", () => {
    expect(prefsToProfile({ released: "2000-" }).released).toBe("2000-");
    expect(prefsToProfile({ released: "2025-" }).released).toBeNull();
    expect(prefsToProfile({ released: "junk" }).released).toBeNull();
    expect(profileToPrefs(prefsToProfile({ released: "2010-2020" }))).toEqual({ released: "2010-2020" });
    const empty = { services: null, languages: null, minCritics: null, minAudience: null, minVotes: null };
    expect(resolveDefaults({ ...empty, released: "2000-" }, { lang: "fr" })).toEqual({ released: "2000-" }); // a profile with only Released counts
    expect(resolveDefaults({ ...empty, released: null }, { lang: "fr" })).toEqual({ lang: "fr" });
  });
});

describe("Released in saved views", () => {
  it("is part of a Now view, always written out", () => {
    expect(canonicalParams({ services: "netflix" }, "home").released).toBe("2025-");
    expect(canonicalParams({ services: "netflix", released: "2000-", rt: "90" }, "home")).toMatchObject({ services: "netflix", released: "2000-", rt: "90" });
  });
  it("is not part of Coming soon or In Theaters views", () => {
    expect(canonicalParams({ released: "2000-", when: "soon" }, "home")).not.toHaveProperty("released");
    expect(canonicalParams({ released: "2000-" }, "theaters")).not.toHaveProperty("released");
  });
  it("applying a view sets its years on top of my defaults, and back to default when it has the built-in", () => {
    const view = canonicalParams({ released: "2000-", services: "netflix", rt: "90" }, "home");
    expect(viewToUrlParams(view, {}, "home")).toMatchObject({ released: "2000-", services: "netflix", rt: "90" });
    const builtin = canonicalParams({ services: "netflix" }, "home");
    expect(viewToUrlParams(builtin, {}, "home")).not.toHaveProperty("released");
    // With my default = since 2000, a 2025+ view needs the year in the URL and a since-2000 view needs nothing
    expect(viewToUrlParams(builtin, { released: "2000-" }, "home")).toMatchObject({ released: "2025-" });
    expect(viewToUrlParams(view, { released: "2000-" }, "home")).not.toHaveProperty("released");
  });
  it("matches a view only when the years agree", () => {
    const view = canonicalParams({ released: "2000-", rt: "90" }, "home");
    expect(matchesView({ released: "2000-", rt: "90" }, view, "home")).toBe(true);
    expect(matchesView({ rt: "90" }, view, "home")).toBe(false);
    expect(matchesView({ released: "2000-2100", rt: "90" }, view, "home")).toBe(true);
  });
});

describe("Settings validation", () => {
  const ok = { services: [], languages: ["en"], minCritics: 20, minAudience: 500, minVotes: 1000 };
  it("accepts year ranges, omitted = unchanged", () => {
    for (const released of ["2025-", "2000-", "2000-2010", "2015", "-2010"]) expect(settingsInput.safeParse({ ...ok, released }).success).toBe(true);
    expect(settingsInput.parse(ok).released).toBeUndefined();
  });
  it("rejects anything else", () => {
    for (const released of ["", "abc", "2000-2010-2020", "20000-", "<script>", "2000 - 2010"]) expect(settingsInput.safeParse({ ...ok, released }).success).toBe(false);
  });
});
