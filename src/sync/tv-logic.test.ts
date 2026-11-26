import { describe, expect, it } from "vitest";
import { SYNC_CONFIG } from "./config";
import {
  compactNetworks,
  episodeRunTime,
  hasExcludedGenre,
  hasUpcoming,
  inShowCatalog,
  isShowListed,
  isShowNotable,
  nextShowRefreshAt,
  refreshTier,
  seasonDates,
  showDetailsDue,
  showEraFor,
  showRatingsIntervalDays,
  usContentRating,
  type ShowListingInput,
} from "./tv-logic";
import { tvPasses } from "./tv";

const TODAY = "2026-11-26";
const season = (n: number, airDate: string | null, episodes = 8) => ({ season_number: n, air_date: airDate, episode_count: episodes });

describe("seasonDates: latest / next season, specials excluded", () => {
  it("The Bear: S5 on 2026-06-25 is the latest, nothing next", () => {
    const d = seasonDates({
      first_air_date: "2022-06-23",
      last_air_date: "2026-08-20",
      seasons: [season(0, "2022-01-01", 3), season(1, "2022-06-23", 8), season(2, "2023-06-22", 10), season(3, "2024-06-26", 10), season(4, "2025-06-25", 10), season(5, "2026-06-25", 8)],
    }, TODAY);
    expect(d.latest).toEqual({ number: 5, airDate: "2026-06-25" });
    expect(d.next).toBeNull();
    expect(d.numberOfSeasons).toBe(5);
    expect(d.numberOfEpisodes).toBe(8 + 10 + 10 + 10 + 8); // the special's 3 episodes don't count
    expect(d.seasons.map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
  });

  it("a special that aired after the real seasons is never the latest season", () => {
    const d = seasonDates({ first_air_date: "2020-01-01", seasons: [season(0, "2026-11-01", 1), season(1, "2020-01-01"), season(2, "2022-01-01")] }, TODAY);
    expect(d.latest).toEqual({ number: 2, airDate: "2022-01-01" });
  });

  it("an announced future season is next and not counted or 'latest'", () => {
    const d = seasonDates({ first_air_date: "2022-02-18", seasons: [season(1, "2022-02-18"), season(2, "2025-01-17"), season(3, "2027-03-04", 9)] }, TODAY);
    expect(d.latest).toEqual({ number: 2, airDate: "2025-01-17" });
    expect(d.next).toEqual({ number: 3, airDate: "2027-03-04" });
    expect(d.numberOfSeasons).toBe(2);
    expect(d.numberOfEpisodes).toBe(16);
  });

  it("a season with no date yet is neither latest nor next", () => {
    const d = seasonDates({ first_air_date: "2022-02-18", seasons: [season(1, "2022-02-18"), season(2, null, 0)] }, TODAY);
    expect(d.latest).toEqual({ number: 1, airDate: "2022-02-18" });
    expect(d.next).toBeNull();
  });

  it("next_episode_to_air counts only when it is episode 1 of a later season", () => {
    const base = { first_air_date: "2020-01-01", seasons: [season(1, "2020-01-01"), season(2, "2021-01-01")] };
    const premiere = seasonDates({ ...base, next_episode_to_air: { air_date: "2026-12-08", season_number: 3, episode_number: 1 } }, TODAY);
    expect(premiere.next).toEqual({ number: 3, airDate: "2026-12-08" });
    expect(premiere.nextEpisodeAirDate).toBe("2026-12-08");
    const midSeason = seasonDates({ ...base, next_episode_to_air: { air_date: "2026-12-02", season_number: 2, episode_number: 6 } }, TODAY);
    expect(midSeason.next).toBeNull();
    expect(midSeason.nextEpisodeAirDate).toBe("2026-12-02");
    expect(midSeason.latest?.number).toBe(2);
  });

  it("a series that hasn't premiered: season 1 is next, nothing latest, no counts", () => {
    const d = seasonDates({ first_air_date: "2027-01-10", seasons: [season(1, "2027-01-10", 8)] }, TODAY);
    expect(d.latest).toBeNull();
    expect(d.next).toEqual({ number: 1, airDate: "2027-01-10" });
    expect(d.numberOfSeasons).toBeNull();
    expect(d.numberOfEpisodes).toBeNull();
    const noSeasonList = seasonDates({ first_air_date: "2027-01-10", seasons: [] }, TODAY);
    expect(noSeasonList.next).toEqual({ number: 1, airDate: "2027-01-10" });
  });

  it("a show that started but whose seasons have no dates: season 1 airs since the first air date", () => {
    const d = seasonDates({ first_air_date: "2026-10-01", seasons: [season(1, null, 10)] }, TODAY);
    expect(d.latest).toEqual({ number: 1, airDate: "2026-10-01" });
    expect(d.numberOfSeasons).toBe(1);
  });

  it("a season premiering today is already the latest; a stale past next-episode date is dropped", () => {
    const d = seasonDates({ first_air_date: "2020-01-01", seasons: [season(1, "2020-01-01"), season(2, TODAY)], next_episode_to_air: { air_date: "2026-11-01", season_number: 2, episode_number: 1 } }, TODAY);
    expect(d.latest).toEqual({ number: 2, airDate: TODAY });
    expect(d.next).toBeNull();
    expect(d.nextEpisodeAirDate).toBeNull();
  });

  it("falls back to TMDB's own counts when there is no season list", () => {
    const d = seasonDates({ first_air_date: "2010-01-01", seasons: undefined, number_of_seasons: 4, number_of_episodes: 40 }, TODAY);
    expect(d.numberOfSeasons).toBe(4);
    expect(d.numberOfEpisodes).toBe(40);
  });
});

describe("small TMDB mappers", () => {
  it("episode run time: first non-zero, else the last episode's", () => {
    expect(episodeRunTime({ episode_run_time: [0, 45] })).toBe(45);
    expect(episodeRunTime({ episode_run_time: [], last_episode_to_air: { runtime: 62 } })).toBe(62);
    expect(episodeRunTime({ episode_run_time: [] })).toBeNull();
  });
  it("US content rating only", () => {
    expect(usContentRating({ content_ratings: { results: [{ iso_3166_1: "GB", rating: "15" }, { iso_3166_1: "US", rating: "TV-MA" }] } })).toBe("TV-MA");
    expect(usContentRating({ content_ratings: { results: [{ iso_3166_1: "GB", rating: "15" }] } })).toBeNull();
    expect(usContentRating({})).toBeNull();
  });
  it("networks carry our service key when we know the network (never a store)", () => {
    const n = compactNetworks({ networks: [{ id: 213, name: "Netflix" }, { id: 49, name: "HBO" }, { id: 2552, name: "Apple TV" }, { id: 6, name: "NBC" }, { id: 192, name: "YouTube" }] });
    expect(n.map((x) => x.service)).toEqual(["netflix", "hbo-max", "apple-tv", null, null]);
  });
});

const show = (o: Partial<ShowListingInput> = {}): ShowListingInput => ({
  adult: false, genreIds: [18], isAvailable: true, firstAirDate: "2022-06-23", lastAirDate: "2026-08-20", latestSeasonAirDate: "2026-06-25", nextSeasonAirDate: null,
  tmdbVoteCount: 500, tmdbPopularity: 30, imdbVotes: null, ...o,
});

describe("catalog rules", () => {
  it("is in the catalog when it first aired since 2000 or had any season since", () => {
    expect(inShowCatalog({ firstAirDate: "2005-03-01", lastAirDate: null, latestSeasonAirDate: null, nextSeasonAirDate: null })).toBe(true);
    expect(inShowCatalog({ firstAirDate: "1989-12-17", lastAirDate: "2026-05-01", latestSeasonAirDate: "2026-02-01", nextSeasonAirDate: null })).toBe(true); // long-running
    expect(inShowCatalog({ firstAirDate: "1989-12-17", lastAirDate: "1997-05-01", latestSeasonAirDate: "1996-09-01", nextSeasonAirDate: null })).toBe(false);
  });

  it("era notability: older shows need more votes (TMDB or IMDb)", () => {
    expect(showEraFor("2025-01-01").minTmdbVotes).toBe(10);
    expect(showEraFor("2020-01-01").minTmdbVotes).toBe(40);
    expect(showEraFor("2012-01-01").minTmdbVotes).toBe(75);
    expect(showEraFor("2003-01-01").minTmdbVotes).toBe(100);
    expect(showEraFor("1989-12-17").minTmdbVotes).toBe(150); // began before 2000 but kept airing
    expect(showEraFor(null).minTmdbVotes).toBe(150);
    const n = (firstAirDate: string, o: Partial<ShowListingInput> = {}) => isShowNotable({ ...show({ firstAirDate, tmdbPopularity: 1, tmdbVoteCount: 0 }), ...o }, TODAY);
    expect(n("2025-03-01", { tmdbVoteCount: 12 })).toBe(true);
    expect(n("2025-03-01", { tmdbVoteCount: 9 })).toBe(false);
    expect(n("2019-03-01", { tmdbVoteCount: 45 })).toBe(true);
    expect(n("2012-03-01", { tmdbVoteCount: 45 })).toBe(false);
    expect(n("2012-03-01", { tmdbVoteCount: 45, imdbVotes: 5200 })).toBe(true); // IMDb votes qualify too
    expect(n("2003-03-01", { tmdbVoteCount: 99, imdbVotes: 7000 })).toBe(false);
    expect(n("2003-03-01", { tmdbVoteCount: 100 })).toBe(true);
  });

  it("popularity qualifies only the newest era (new shows have no votes yet)", () => {
    expect(isShowNotable(show({ firstAirDate: "2026-10-01", tmdbVoteCount: 2, tmdbPopularity: 40 }), TODAY)).toBe(true);
    expect(isShowNotable(show({ firstAirDate: "2012-10-01", tmdbVoteCount: 2, tmdbPopularity: 40 }), TODAY)).toBe(false);
  });

  it("excludes News, Talk and Soap genres, keeps Reality, Kids, Animation, Documentary", () => {
    expect(hasExcludedGenre([10763])).toBe(true);
    expect(hasExcludedGenre([18, 10767])).toBe(true);
    expect(hasExcludedGenre([10766])).toBe(true);
    for (const g of [10764, 10762, 16, 99]) expect(hasExcludedGenre([g])).toBe(false);
    expect(isShowListed(show({ genreIds: [10767] }), TODAY)).toBe(false);
    expect(isShowListed(show({ genreIds: [10764] }), TODAY)).toBe(true);
  });

  it("the excluded genres are configurable", () => {
    const cfg = { ...SYNC_CONFIG, tv: { ...SYNC_CONFIG.tv, excludedGenres: [10764] as readonly number[] } };
    expect(hasExcludedGenre([10764], cfg)).toBe(true);
    expect(hasExcludedGenre([10767], cfg)).toBe(false);
  });

  it("skips adult shows and shows that aren't on a service and have nothing announced", () => {
    expect(isShowListed(show({ adult: true }), TODAY)).toBe(false);
    expect(isShowListed(show({ isAvailable: false }), TODAY)).toBe(false);
    expect(isShowListed(show({ isAvailable: false, nextSeasonAirDate: "2027-02-01" }), TODAY)).toBe(true);
  });

  it("an announced premiere that isn't on a service needs a little popularity", () => {
    const upcoming = { isAvailable: false, firstAirDate: "2027-01-10", latestSeasonAirDate: null, lastAirDate: null, nextSeasonAirDate: "2027-01-10", tmdbVoteCount: 0 };
    expect(isShowListed(show({ ...upcoming, tmdbPopularity: 12 }), TODAY)).toBe(true);
    expect(isShowListed(show({ ...upcoming, tmdbPopularity: 1 }), TODAY)).toBe(false);
  });

  it("an announced date counts only within a year ahead, and for a week after it has come", () => {
    expect(hasUpcoming("2027-11-25", TODAY)).toBe(true);
    expect(hasUpcoming("2027-11-28", TODAY)).toBe(false);
    expect(hasUpcoming("2026-11-20", TODAY)).toBe(true); // release-day grace
    expect(hasUpcoming("2026-11-18", TODAY)).toBe(false);
    expect(hasUpcoming(null, TODAY)).toBe(false);
  });
});

describe("tiered refresh", () => {
  const m = (o: Record<string, string | null> = {}) => ({ status: "Ended", latestSeasonAirDate: null, nextSeasonAirDate: null, nextEpisodeAirDate: null, ...o });
  it("tiers: airing / returning / ended", () => {
    expect(refreshTier(m({ status: "In Production" }), TODAY)).toBe("airing");
    expect(refreshTier(m({ status: "Planned" }), TODAY)).toBe("airing");
    expect(refreshTier(m({ status: "Returning Series", latestSeasonAirDate: "2026-09-01" }), TODAY)).toBe("airing"); // season in the last 90 days
    expect(refreshTier(m({ status: "Returning Series", nextSeasonAirDate: "2027-01-10" }), TODAY)).toBe("airing"); // premiere within 90 days
    expect(refreshTier(m({ status: "Returning Series", nextEpisodeAirDate: "2026-12-02" }), TODAY)).toBe("airing");
    expect(refreshTier(m({ status: "Returning Series", latestSeasonAirDate: "2025-03-01" }), TODAY)).toBe("returning");
    expect(refreshTier(m({ status: "Returning Series", nextSeasonAirDate: "2027-09-01" }), TODAY)).toBe("returning");
    expect(refreshTier(m({ status: "Ended", latestSeasonAirDate: "2020-03-01" }), TODAY)).toBe("ended");
    expect(refreshTier(m({ status: "Canceled", latestSeasonAirDate: "2020-03-01" }), TODAY)).toBe("ended");
  });

  it("due by tier: daily / every 3 days / weekly", () => {
    const now = new Date("2026-11-26T15:00:00Z");
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const airing = m({ status: "In Production" });
    const returning = m({ status: "Returning Series", latestSeasonAirDate: "2025-03-01" });
    const ended = m({ status: "Ended", latestSeasonAirDate: "2018-03-01" });
    expect(showDetailsDue({ ...airing, detailsFetchedAt: null }, now)).toBe(true);
    expect(showDetailsDue({ ...airing, detailsFetchedAt: ago(1) }, now)).toBe(true); // daily tier: every run
    expect(showDetailsDue({ ...returning, detailsFetchedAt: ago(30) }, now)).toBe(false);
    expect(showDetailsDue({ ...returning, detailsFetchedAt: ago(67) }, now)).toBe(true); // 3 days minus the slack
    expect(showDetailsDue({ ...ended, detailsFetchedAt: ago(24 * 5) }, now)).toBe(false);
    expect(showDetailsDue({ ...ended, detailsFetchedAt: ago(24 * 7 - 5) }, now)).toBe(true);
  });
});

describe("scores refresh cadence", () => {
  const m = (o: Record<string, string | null> = {}) => ({ status: "Ended", latestSeasonAirDate: null, nextSeasonAirDate: null, nextEpisodeAirDate: null, lastAirDate: null, ...o });
  it("recently active shows every 2–7 days, others monthly, long-ended every 90", () => {
    expect(showRatingsIntervalDays(m({ status: "Returning Series", latestSeasonAirDate: "2026-11-10" }), TODAY)).toBe(2);
    expect(showRatingsIntervalDays(m({ status: "Returning Series", latestSeasonAirDate: "2026-03-01", nextEpisodeAirDate: "2026-11-30" }), TODAY)).toBe(2);
    expect(showRatingsIntervalDays(m({ status: "Returning Series", latestSeasonAirDate: "2026-09-20" }), TODAY)).toBe(7);
    expect(showRatingsIntervalDays(m({ status: "Returning Series", latestSeasonAirDate: "2025-06-01" }), TODAY)).toBe(30);
    expect(showRatingsIntervalDays(m({ status: "Ended", latestSeasonAirDate: "2022-06-01", lastAirDate: "2022-08-01" }), TODAY)).toBe(90);
    const now = new Date("2026-11-26T12:00:00Z");
    expect(nextShowRefreshAt(m({ status: "Returning Series", latestSeasonAirDate: "2026-11-10" }), now).toISOString()).toBe("2026-11-28T12:00:00.000Z");
  });
});

describe("discover passes", () => {
  it("announced premieres, recent premieres, every year back to 2000, then older long-running shows", () => {
    const p = tvPasses(TODAY);
    expect(p.map((x) => x.kind).slice(0, 3)).toEqual(["upcoming", "recent", "year"]);
    const years = p.filter((x) => x.kind === "year").map((x) => x.year);
    expect(years[0]).toBe(2026);
    expect(years[years.length - 1]).toBe(2000);
    expect(p[p.length - 1].kind).toBe("legacy");
    expect(p[p.length - 1].params).toMatchObject({ firstAirTo: "1999-12-31", airDateGte: "2000-01-01" });
    // each year uses its era's TMDB-votes floor; genres are skipped
    expect(p.find((x) => x.year === 2026)!.params.minVotes).toBe(10);
    expect(p.find((x) => x.year === 2020)!.params.minVotes).toBe(40);
    expect(p.find((x) => x.year === 2000)!.params.minVotes).toBe(100);
    expect(p[0].params).toMatchObject({ watchable: false, firstAirFrom: TODAY, firstAirTo: "2027-11-26" });
    for (const x of p) expect(x.params.withoutGenres).toEqual([10763, 10767, 10766]);
  });
});
