import { describe, expect, it } from "vitest";
import { ACTIVITY_SORTS, OPEN, guardActivityParams, parseActivityParams, ratingFiltersFor, sortsFor as activitySorts } from "./activity-view";
import { flattenParams } from "./defaults";
import { SCORE_SORT_KEYS, allowedSorts, isScoreSort, stripScoreParams } from "./hide-ratings";
import { LIST_SORTS, parseListParams } from "./list-view";
import { applyHideRatings, DEFAULT_FILTERS, parseFilters, SORTS, SOON_SORTS, sortsFor, THEATER_SORTS } from "./movie-filters";
import { DEFAULT_SHOW_FILTERS, SHOW_SORTS, SHOW_SOON_SORTS, parseShowFilters, showSortsFor } from "./show-filters";
import { friendLine } from "./home-sections-data";
import { hasScoreRules, summarizeView } from "./smart-list";
import { profileActivityParams } from "./profile-activity";

const SCORE_KEYS = ["tomatometer", "popcornmeter", "imdb", "rt", "pop"];
const keys = (xs: readonly { key: string }[]) => xs.map((s) => s.key);
const names = { genreName: () => "Horror", serviceName: (k: string) => k };

describe("Hide ratings: which sorts, filters and params are allowed", () => {
  it("knows the score sorts, and popularity is not one", () => {
    for (const k of SCORE_KEYS) expect(isScoreSort(k)).toBe(true);
    for (const k of ["newest", "popular", "title", "theatrical", "rating", "rated", "added", "list", "short"]) expect(isScoreSort(k)).toBe(false);
    expect(SCORE_SORT_KEYS).toEqual(expect.arrayContaining(SCORE_KEYS));
    expect(isScoreSort("reviews")).toBe(false); // "Most reviewed" counts reviews, it shows no score: spoiler-free users keep it
  });

  it("every sort menu loses every score sort and keeps the rest (movies, theaters, soon, TV, lists, activity)", () => {
    const menus: [string, readonly { key: string }[], readonly { key: string }[]][] = [
      ["home", SORTS, sortsFor("home", "now", true)],
      ["theaters", THEATER_SORTS, sortsFor("theaters", "now", true)],
      ["home soon", SOON_SORTS, sortsFor("home", "soon", true)],
      ["tv", SHOW_SORTS, showSortsFor("now", true)],
      ["tv soon", SHOW_SOON_SORTS, showSortsFor("soon", true)],
      ["lists", LIST_SORTS, allowedSorts(LIST_SORTS, true)],
    ];
    for (const [name, all, hidden] of menus) {
      expect(keys(hidden).filter((k) => SCORE_KEYS.includes(k)), name).toEqual([]);
      expect(keys(hidden), name).toEqual(keys(all).filter((k) => !SCORE_KEYS.includes(k)));
    }
    // "Most popular" / "Most anticipated" (popularity) stay; so do the non-score sorts.
    expect(keys(sortsFor("home", "now", true))).toEqual(["newest", "theatrical", "reviews", "title"]);
    expect(keys(showSortsFor("now", true))).toEqual(["newest", "reviews", "title", "popular"]);
    expect(keys(sortsFor("theaters", "now", true))).toEqual(["newest", "reviews", "title", "popular"]);
    expect(keys(showSortsFor("soon", true))).toEqual(["newest", "popular", "title"]);
    // Off = the full menus, unchanged.
    expect(keys(sortsFor("home", "now"))).toEqual(keys(SORTS));
    expect(keys(showSortsFor("now"))).toEqual(keys(SHOW_SORTS));
  });

  it("the activity browser: score sorts go for everyone; somebody else's rating sorts and filters go too, mine stay", () => {
    const mine = { hideRatings: true, self: true };
    const theirs = { hideRatings: true, self: false };
    expect(keys(activitySorts("all", mine))).toEqual(keys(ACTIVITY_SORTS).filter((k) => !["rt", "pop", "imdb"].includes(k)));
    expect(keys(activitySorts("all", mine))).toEqual(expect.arrayContaining(["rating", "rated"]));
    expect(keys(activitySorts("all", theirs))).not.toEqual(expect.arrayContaining(["rating"]));
    expect(keys(activitySorts("all", theirs))).not.toContain("rated");
    expect(keys(activitySorts("all", theirs))).not.toContain("imdb");
    expect(keys(activitySorts("all", OPEN))).toEqual(keys(ACTIVITY_SORTS));
    expect(ratingFiltersFor(theirs)).toEqual([]);
    expect(ratingFiltersFor(mine).length).toBeGreaterThan(0);
    expect(ratingFiltersFor(OPEN).length).toBeGreaterThan(0);
  });

  it("URL params: score filters and score sorts are ignored for a spoiler-free user, everything else is kept", () => {
    const url = { rt: "80", pop: "70", imdb: "7", critics: "50", audience: "9", votes: "10", sort: "tomatometer", genres: "27", lang: "en" };
    expect(stripScoreParams(url, true)).toEqual({ genres: "27", lang: "en" });
    expect(stripScoreParams({ sort: "popular", rt: "1" }, true)).toEqual({ sort: "popular" });
    expect(stripScoreParams(url, false)).toBe(url);
    expect(flattenParams({ rt: "80", sort: "imdb", genres: ["27"] }, true)).toEqual({ genres: "27" });
    expect(flattenParams({ rt: "80", sort: "imdb" })).toEqual({ rt: "80", sort: "imdb" });
  });

  it("applyHideRatings: no score filters, a score sort falls back to the default, a saved view asking for one doesn't error", () => {
    const asked = parseFilters({ rt: "80", pop: "70", imdb: "7", sort: "tomatometer" });
    expect([asked.minRt, asked.minPop, asked.minImdb, asked.sort]).toEqual([80, 70, 7, "tomatometer"]);
    const f = applyHideRatings(asked, true);
    expect([f.minRt, f.minPop, f.minImdb, f.sort, f.hideRatings]).toEqual([null, null, null, "newest", true]);
    expect(applyHideRatings(parseFilters({ sort: "title", genres: "27" }), true)).toMatchObject({ sort: "title", genres: [27], hideRatings: true });
    expect(applyHideRatings(parseFilters({ sort: "popular" }, "theaters"), true).sort).toBe("popular");
    const tv = applyHideRatings(parseShowFilters({ sort: "imdb", rt: "50" }), true);
    expect([tv.sort, tv.minRt, tv.hideRatings]).toEqual(["newest", null, true]);
    expect(applyHideRatings(DEFAULT_FILTERS, false)).toBe(DEFAULT_FILTERS);
    expect(applyHideRatings(DEFAULT_SHOW_FILTERS, false)).toBe(DEFAULT_SHOW_FILTERS);
  });

  it("lists and the activity browser fall back to their default sort", () => {
    expect(parseListParams({ sort: "imdb" }).sort).toBe("imdb");
    expect(parseListParams({ sort: "imdb" }, true).sort).toBe("list");
    expect(parseListParams({ sort: "added" }, true).sort).toBe("added");
    expect(parseActivityParams({ sort: "rt" }, "watched").sort).toBe("rt");
    expect(parseActivityParams({ sort: "rt" }, "watched", { hideRatings: true, self: true }).sort).toBe("recent");
    // somebody else's profile: no rating sort, no rating filter, no "has a review"
    const theirs = { hideRatings: true, self: false };
    const p = parseActivityParams({ sort: "rating", shelf: "all", rating: "4", review: "1" }, "watched", theirs);
    expect([p.sort, p.rating, p.review]).toEqual(["recent", "any", false]);
    // mine: my own rating stays
    const mine = parseActivityParams({ sort: "rating", shelf: "all", rating: "4", review: "1" }, "watched", { hideRatings: true, self: true });
    expect([mine.sort, mine.rating, mine.review]).toEqual(["rating", "4", true]);
    expect(guardActivityParams(parseActivityParams({ sort: "imdb", rating: "rated" }, "watched"), theirs)).toMatchObject({ sort: "recent", rating: "any", review: false });
    // the legacy ?tab=ratings link on somebody else's profile is just their shelves
    expect(profileActivityParams({ tab: "ratings" }, false, true)).toMatchObject({ rating: "any", sort: "recent" });
  });

  it("smart lists: score rules and a score sort are not spelled out, and the rule is detected", () => {
    const params = { rt: "60", genres: "27", sort: "tomatometer", lang: "en" };
    expect(summarizeView(params, "home", names)).toContain("Tomatometer 60+");
    expect(summarizeView(params, "home", names)).toContain("best Tomatometer first");
    const hidden = summarizeView(params, "home", names, undefined, true);
    expect(hidden).not.toMatch(/Tomatometer|Popcornmeter|IMDb/);
    expect(hidden).toContain("Horror");
    expect(summarizeView({ sort: "popular" }, "home", names, undefined, true)).toContain("most popular first");
    expect(hasScoreRules(params)).toBe(true);
    expect(hasScoreRules({ genres: "27", critics: "20" })).toBe(false);
  });

  it("'Friends are watching': no star in the line", () => {
    expect(friendLine(["Sam"], { rating: 18, status: "watched" })).toBe("Sam ★4.5");
    expect(friendLine(["Sam"], { rating: 18, status: "watched" }, true)).toBe("Sam watched it");
    expect(friendLine(["Sam"], { rating: null, status: "watching" }, true)).toBe("Sam is watching");
  });
});
