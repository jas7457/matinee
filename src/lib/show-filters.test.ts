import { describe, expect, it } from "vitest";
import { DEFAULT_SHOW_FILTERS, parseShowFilters, SHOW_FILTER_KEYS, showSortsFor } from "./show-filters";
import { isEndedStatus, seasonsLabel, showChip, showRunLine, showSoon, showYears, tmdbShowWatchUrl } from "./show-format";

const TODAY = "2026-11-26";

describe("parseShowFilters", () => {
  it("defaults: English, any year, newest, Now, no status", () => {
    expect(parseShowFilters({}, 2026)).toEqual(DEFAULT_SHOW_FILTERS);
  });
  it("reads the movie keys with the same meaning, plus status", () => {
    const f = parseShowFilters({ services: "netflix,hulu", types: "subscription,bogus", genres: "18,x,10765", lang: "all", released: "last-5", len: "45", rt: "80", pop: "70", imdb: "7.5", critics: "10", audience: "100", votes: "500", sort: "imdb", status: "ended,bogus,ended" }, 2026);
    expect(f).toMatchObject({
      services: ["netflix", "hulu"], types: ["subscription"], genres: [18, 10765], languages: [], released: "last-5", releasedFrom: 2022, releasedTo: null, maxLen: 45,
      minRt: 80, minPop: 70, minImdb: 7.5, minCritics: 10, minAudience: 100, minVotes: 500, sort: "imdb", status: ["ended"],
    });
  });
  it("sorts are per view: Soonest / Most anticipated on Coming soon; unknown sorts fall back to newest", () => {
    expect(parseShowFilters({ sort: "popular" }).sort).toBe("popular");
    expect(parseShowFilters({ sort: "theatrical" }).sort).toBe("newest");
    expect(parseShowFilters({ when: "soon", sort: "popular" })).toMatchObject({ when: "soon", sort: "popular" });
    expect(showSortsFor("soon")[0].label).toBe("Soonest");
    expect(showSortsFor("now")[0].label).toBe("Newest");
    expect(showSortsFor("now").map((s) => s.key)).toEqual(["newest", "tomatometer", "popcornmeter", "imdb", "title", "popular"]);
  });
  it("junk values fall back to defaults", () => {
    const f = parseShowFilters({ len: "9999", rt: "abc", lang: "xx1", status: "", released: "nonsense" }, 2026);
    expect(f).toMatchObject({ maxLen: null, minRt: null, languages: ["en"], status: [], released: "all" });
  });
  it("URL keys are the movie ones plus status", () => {
    expect([...SHOW_FILTER_KEYS]).toEqual(["services", "types", "genres", "lang", "released", "len", "rt", "pop", "imdb", "critics", "audience", "votes", "sort", "status"]);
  });
});

describe("chips and labels", () => {
  const s = (o = {}) => ({ latestSeasonNumber: 5, latestSeasonAirDate: "2026-06-25", nextSeasonNumber: null, nextSeasonAirDate: null, nextEpisodeAirDate: null, status: "Returning Series", ...o });
  it("Now chip: S5 · Jun 25, New ep Dec 2 within a week, S5 · 2019 when two years back, Ended", () => {
    expect(showChip(s(), TODAY)).toEqual({ label: "S5 · Jun 25", recent: false });
    expect(showChip(s({ nextEpisodeAirDate: "2026-12-02" }), TODAY).label).toBe("New ep Dec 2");
    expect(showChip(s({ nextEpisodeAirDate: "2026-12-20" }), TODAY).label).toBe("S5 · Jun 25"); // not within a week
    expect(showChip(s({ nextEpisodeAirDate: "2026-12-02", nextSeasonAirDate: "2026-12-02", nextSeasonNumber: 6 }), TODAY).label).toBe("S5 · Jun 25"); // a premiere isn't "new ep"
    expect(showChip(s({ latestSeasonAirDate: "2019-04-01" }), TODAY).label).toBe("S5 · 2019");
    expect(showChip(s({ latestSeasonAirDate: "2025-04-01" }), TODAY).label).toBe("S5 · Apr 1, 2025");
    expect(showChip(s({ latestSeasonAirDate: null, latestSeasonNumber: null, status: "Ended" }), TODAY).label).toBe("Ended");
    expect(showChip(s({ latestSeasonAirDate: "2026-11-22" }), TODAY).recent).toBe(true);
    expect(showChip(s({ latestSeasonAirDate: "2026-11-18" }), TODAY).recent).toBe(false); // 8 days ago
  });
  it("Coming soon chip: S6 · Dec 8, Out today, series premiere", () => {
    expect(showSoon(s({ nextSeasonNumber: 6, nextSeasonAirDate: "2026-12-08" }), TODAY)).toMatchObject({ chip: "S6 · Dec 8", kind: "season", out: false, seasonNumber: 6, week: "Fri, Dec 4" });
    expect(showSoon(s({ nextSeasonNumber: 6, nextSeasonAirDate: TODAY }), TODAY)).toMatchObject({ chip: "S6 · Out today", out: true, week: "Out now", relative: "Out today" });
    expect(showSoon(s({ nextSeasonNumber: 6, nextSeasonAirDate: "2026-11-22" }), TODAY)!.chip).toBe("S6 · Out Nov 22");
    expect(showSoon(s({ latestSeasonNumber: null, latestSeasonAirDate: null, nextSeasonNumber: 1, nextSeasonAirDate: "2027-01-10" }), TODAY)).toMatchObject({ kind: "series", chip: "S1 · Jan 10, 2027" });
    expect(showSoon(s(), TODAY)).toBeNull();
  });
  it("years running", () => {
    expect(showYears({ firstAirDate: "2022-06-23", lastAirDate: "2026-08-01", status: "Returning Series" }, TODAY)).toBe("2022–present");
    expect(showYears({ firstAirDate: "2019-01-01", lastAirDate: "2024-05-01", status: "Ended" }, TODAY)).toBe("2019–2024");
    expect(showYears({ firstAirDate: "2019-01-01", lastAirDate: "2019-12-01", status: "Canceled" }, TODAY)).toBe("2019");
    expect(showYears({ firstAirDate: "2027-01-10", lastAirDate: null, status: "Planned" }, TODAY)).toBe("2027");
    expect(showYears({ firstAirDate: null, lastAirDate: null, status: null }, TODAY)).toBeNull();
    expect(isEndedStatus("Canceled")).toBe(true);
    expect(isEndedStatus("Returning Series")).toBe(false);
  });
  it("run line, seasons label, TMDB link", () => {
    expect(showRunLine(s({ status: "Ended" }), TODAY)).toBe("Ended · Latest season Jun 25");
    expect(showRunLine(s({ status: "Ended", latestSeasonAirDate: "2019-04-01" }), TODAY)).toBe("Ended · Latest season Apr 1, 2019");
    expect(showRunLine(s({ nextSeasonNumber: 6, nextSeasonAirDate: "2027-03-04" }), TODAY)).toBe("Season 6 premieres Mar 4, 2027");
    expect(showRunLine(s({ nextEpisodeAirDate: "2026-11-29", latestSeasonNumber: 4 }), TODAY)).toBe("Season 4 airing · New episode Nov 29");
    expect(showRunLine(s({ status: "In Production", latestSeasonNumber: 2 }), TODAY)).toBe("Season 3 in production");
    expect(showRunLine(s(), TODAY)).toBe("Latest season Jun 25");
    expect(seasonsLabel(1)).toBe("1 season");
    expect(seasonsLabel(5)).toBe("5 seasons");
    expect(seasonsLabel(null)).toBeNull();
    expect(tmdbShowWatchUrl(136315)).toBe("https://www.themoviedb.org/tv/136315/watch?locale=US");
  });
});
