import { describe, expect, it } from "vitest";
import { applyChanges, effectiveParams, explicitParams } from "./defaults";
import { DEFAULT_THRESHOLDS, parseFilters, sortsFor } from "./movie-filters";
import { switchWhen } from "./when";
import { canonicalParams, matchesView, viewToUrlParams } from "./view-params";

describe("switchWhen (the Now / Coming soon switch and the URL)", () => {
  it("only ever writes when=soon; Now is no param at all", () => {
    expect(switchWhen({}, "soon", "theaters")).toEqual({ when: "soon" });
    expect(switchWhen({ when: "soon" }, "now", "theaters")).toEqual({});
    expect(switchWhen({}, "now", "home")).toEqual({});
  });
  it("never adds defaults or settings to the URL", () => {
    const next = switchWhen({}, "soon", "home");
    expect(Object.keys(next)).toEqual(["when"]); // no lang, services, critics, audience, votes
    expect(switchWhen(next, "now", "home")).toEqual({});
  });
  it("keeps every filter in both directions: genres, language, services, how you watch, scores and review-count minimums", () => {
    const url = { genres: "27,35", lang: "all", services: "netflix", types: "rent", rt: "80", pop: "70", imdb: "7", critics: "5", audience: "100", votes: "500" };
    expect(switchWhen(url, "soon", "home")).toEqual({ ...url, when: "soon" });
    expect(switchWhen({ ...url, when: "soon" }, "now", "home")).toEqual(url);
    const theaterUrl: Record<string, string> = { ...url };
    delete theaterUrl.services;
    delete theaterUrl.types;
    expect(switchWhen(theaterUrl, "soon", "theaters")).toEqual({ ...theaterUrl, when: "soon" });
    expect(switchWhen({ ...theaterUrl, when: "soon" }, "now", "theaters")).toEqual(theaterUrl);
  });
  it("keeps a sort only when the target view has it", () => {
    expect(switchWhen({ sort: "tomatometer" }, "soon", "theaters")).toEqual({ when: "soon", sort: "tomatometer" }); // score sorts exist in both
    expect(switchWhen({ sort: "title" }, "soon", "home")).toEqual({ when: "soon", sort: "title" });
    expect(switchWhen({ sort: "theatrical" }, "soon", "home")).toEqual({ when: "soon" }); // Theatrical date is Now only
    expect(switchWhen({ when: "soon", sort: "popular" }, "now", "home")).toEqual({}); // Most anticipated has no Now twin on Home
    expect(switchWhen({ sort: "popular" }, "soon", "theaters")).toEqual({ when: "soon", sort: "popular" }); // Most anticipated
    expect(switchWhen({ when: "soon", sort: "popular" }, "now", "theaters")).toEqual({ sort: "popular" }); // Most popular exists there
    expect(switchWhen({ when: "soon", sort: "popular" }, "now", "home")).toEqual({}); // Home has no 'popular'
  });
  it("drops a pending sign-in action", () => {
    expect(switchWhen({ do: "saveview" }, "soon", "home")).toEqual({ when: "soon" });
  });
});

describe("when in filters, defaults and views", () => {
  it("parseFilters: soon only for ?when=soon, and the sorts are the view's own", () => {
    expect(parseFilters({}).when).toBe("now");
    expect(parseFilters({ when: "later" }).when).toBe("now");
    expect(parseFilters({ when: "soon" }, "theaters").when).toBe("soon");
    expect(parseFilters({ when: "soon", sort: "tomatometer" }, "theaters").sort).toBe("tomatometer");
    expect(parseFilters({ when: "soon", sort: "theatrical" }, "home").sort).toBe("newest"); // Now-only sort
    expect(parseFilters({ when: "soon", sort: "popular" }, "home").sort).toBe("popular");
    expect(parseFilters({ sort: "popular" }, "home").sort).toBe("newest");
    expect(sortsFor("home", "soon").map((s) => s.label)).toEqual(["Soonest", "Most anticipated", "Tomatometer", "Popcornmeter", "IMDb rating", "Title A–Z"]);
    expect(sortsFor("theaters", "soon")).toEqual(sortsFor("home", "soon"));
  });
  it("the view is not a filter: it never shows Reset or Save as default, and Now (default) leaves the URL", () => {
    expect(Object.keys(explicitParams({ when: "soon" }, {}))).toEqual([]);
    expect(applyChanges({ when: "soon" }, {}, { when: "now" })).toEqual({});
    expect(applyChanges({}, { lang: "all" }, { when: "soon" })).toEqual({ when: "soon" }); // my defaults stay out
  });
  it("my defaults are in effect on Coming soon without entering the URL", () => {
    const eff = effectiveParams({ lang: "all", services: "netflix", critics: "5" }, { when: "soon" });
    expect(eff).toMatchObject({ when: "soon", lang: "all", services: "netflix" });
    expect(parseFilters(eff, "home")).toMatchObject({ when: "soon", languages: [], services: ["netflix"] });
  });
  it("a saved view remembers Now or Coming soon", () => {
    const now = canonicalParams({ genres: "27", sort: "tomatometer", rt: "80" }, "theaters");
    const soon = canonicalParams({ when: "soon", genres: "27", sort: "popular", rt: "80", types: "rent" }, "theaters");
    expect(now.when).toBeUndefined();
    expect(soon).toMatchObject({ when: "soon", genres: "27", sort: "popular" });
    expect(soon).toMatchObject({ rt: "80" }); // score filters are stored on Coming soon too
    expect(soon.types).toBeUndefined(); // no "how you watch" on the Theaters page
    expect(canonicalParams({ when: "soon", types: "rent", services: "netflix", pop: "70", imdb: "7", critics: "5" }, "home")).toMatchObject({ when: "soon", types: "rent", services: "netflix", pop: "70", imdb: "7", critics: "5" });
    expect(canonicalParams({ when: "soon", sort: "tomatometer" }, "home").sort).toBe("tomatometer");
    expect(matchesView({ when: "soon", genres: "27" }, soon, "theaters")).toBe(false); // different sort
    expect(matchesView({ when: "soon", genres: "27", sort: "popular", rt: "80" }, soon, "theaters")).toBe(true);
    expect(matchesView({ genres: "27", sort: "popular" }, soon, "theaters")).toBe(false); // Now ≠ Coming soon
  });
  it("applying a view sets the view back: Coming soon view → when=soon; Now view → no when", () => {
    const soon = canonicalParams({ when: "soon", genres: "27" }, "home");
    expect(viewToUrlParams(soon, {}, "home")).toMatchObject({ when: "soon", genres: "27" });
    const now = canonicalParams({ genres: "27" }, "home");
    expect(viewToUrlParams(now, {}, "home").when).toBeUndefined();
    // and defaults still don't leak
    expect(viewToUrlParams(soon, { lang: "en", critics: String(DEFAULT_THRESHOLDS.minCritics) }, "home")).toEqual({ when: "soon", genres: "27" });
  });
});
