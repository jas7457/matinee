import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams, explicitParams, flattenParams, prefsFromParams, prefsToProfile, profileToPrefs, resolveDefaults } from "./defaults";
import { DEFAULT_THRESHOLDS, parseFilters } from "./movie-filters";

const mine = { services: "netflix,hulu", lang: "fr", critics: "50" };

describe("resolveDefaults: profile → cookie → built-in", () => {
  const profile = { services: ["max"], languages: null, minCritics: 5, minAudience: null, minVotes: null };
  const empty = { services: null, languages: null, minCritics: null, minAudience: null, minVotes: null };
  it("uses the profile when it has anything", () => {
    expect(resolveDefaults(profile, mine)).toEqual({ services: "max", critics: "5" });
  });
  it("uses the cookie when there is no profile, or an empty one", () => {
    expect(resolveDefaults(null, mine)).toEqual(mine);
    expect(resolveDefaults(empty, mine)).toEqual(mine);
  });
  it("is empty (= built-in defaults) with neither", () => {
    expect(resolveDefaults(null, {})).toEqual({});
    expect(parseFilters(effectiveParams({}, {}))).toMatchObject({ services: [], languages: ["en"], ...DEFAULT_THRESHOLDS });
  });
  it("round-trips cookie prefs through the profile (the sign-in migration)", () => {
    expect(profileToPrefs(prefsToProfile(mine))).toEqual(mine);
    expect(prefsToProfile({ lang: "all" }).languages).toEqual([]);
    expect(profileToPrefs(prefsToProfile({ lang: "all" }))).toEqual({ lang: "all" });
  });
});

describe("URL vs defaults", () => {
  it("defaults fill in what the URL doesn't say; the URL wins", () => {
    const params = effectiveParams(mine, flattenParams({ critics: "10", genres: ["18", "35"] }));
    expect(params).toEqual({ services: "netflix,hulu", lang: "fr", critics: "10", genres: "18" });
    expect(parseFilters(params)).toMatchObject({ services: ["netflix", "hulu"], languages: ["fr"], minCritics: 10, genres: [18] });
  });

  it("an explicit empty services param means 'no filter', even with default services", () => {
    const f = parseFilters(effectiveParams(mine, { services: "" }));
    expect(f.services).toEqual([]);
  });

  it("changing one filter never writes the defaults into the URL", () => {
    const url = applyChanges({}, mine, { genres: "18" });
    expect(url).toEqual({ genres: "18" });
    expect(applyChanges(url, mine, { sort: "imdb" })).toEqual({ genres: "18", sort: "imdb" });
  });

  it("a value equal to the default is removed, not written", () => {
    expect(applyChanges({ services: "hulu" }, mine, { services: "hulu,netflix" })).toEqual({});
    expect(applyChanges({ critics: "10" }, mine, { critics: "50" })).toEqual({});
    expect(applyChanges({}, {}, { lang: "en" })).toEqual({});
    expect(applyChanges({}, {}, { sort: "newest" })).toEqual({});
  });

  it("choosing the built-in value when the default differs is written explicitly", () => {
    expect(applyChanges({}, mine, { lang: "en" })).toEqual({ lang: "en" });
    expect(applyChanges({}, mine, { critics: String(DEFAULT_THRESHOLDS.minCritics) })).toEqual({ critics: String(DEFAULT_THRESHOLDS.minCritics) });
  });

  it("clearing services under default services writes an empty param; with no default it just removes it", () => {
    expect(applyChanges({}, mine, { services: null })).toEqual({ services: "" });
    expect(applyChanges({ services: "max" }, {}, { services: null })).toEqual({});
  });

  it("clearing a threshold goes back to the default (removes the param)", () => {
    expect(applyChanges({ critics: "5" }, mine, { critics: null })).toEqual({});
  });

  it("Reset = empty URL = the defaults; explicitParams ignores entries equal to them", () => {
    expect(explicitParams({}, mine)).toEqual({});
    expect(explicitParams({ utm_source: "x", v: "1", do: "saveview" }, mine)).toEqual({});
    expect(explicitParams({ services: "hulu,netflix", critics: "50", sort: "newest", genres: "18" }, mine)).toEqual({ genres: "18" });
  });

  it("'Save as default' keeps only non-built-in values", () => {
    // critics 5 is the built-in (dropped); audience 500 is not (the built-in is 100); someone who saved the old 20 / 1,000 keeps them
    expect(prefsFromParams({ services: "netflix", lang: "en", critics: "5", audience: "500", votes: "1000", genres: "18" })).toEqual({ services: "netflix", audience: "500", votes: "1000" });
    expect(prefsFromParams({ critics: "20", audience: "100", votes: "500" })).toEqual({ critics: "20" });
  });
});
