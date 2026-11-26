import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";

// The card's client buttons read the router; there is none when rendering to a string.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
import * as s from "../db/schema";
import { ShowCard } from "../components/show-card";
import { MovieCard } from "../components/movie-card";
import { showAsMovie } from "./show-as-movie";
import { airDates, episodesLabel, heroRunLine, seasonsSummary, showStatusLine, statusLabel } from "./show-status";
import { showSoon } from "./show-format";
import { getShowDetail, getShowsByIds, type ShowItem } from "./shows-query";
import { parseShowExtras } from "./tmdb-show-extras";
import { showThemeOf } from "../components/show-detail/show-detail";

const soon = (date: string, out = false) => ({ ...showSoon({ latestSeasonNumber: 5, latestSeasonAirDate: "2024-01-01", nextSeasonNumber: 6, nextSeasonAirDate: date, nextEpisodeAirDate: null, status: "Returning Series" }, "2026-11-26")!, out });

describe("show page wording", () => {
  it("hero status line: streaming, rent or buy, not out yet, not streaming", () => {
    expect(showStatusLine({ streamNames: ["Disney+", "Hulu"], rentNames: ["Apple TV"], soon: null })).toEqual({ kind: "streaming", text: "Streaming on Disney+, Hulu" });
    expect(showStatusLine({ streamNames: ["A", "B", "C", "D", "E"], rentNames: [], soon: null }).text).toBe("Streaming on A, B, C +2");
    expect(showStatusLine({ streamNames: [], rentNames: ["Apple TV", "Prime Video"], soon: null })).toEqual({ kind: "rentbuy", text: "Rent or buy on Apple TV, Prime Video" });
    expect(showStatusLine({ streamNames: [], rentNames: [], soon: soon("2026-12-08") })).toEqual({ kind: "soon", text: "Not streaming yet" });
    expect(showStatusLine({ streamNames: [], rentNames: [], soon: null })).toEqual({ kind: "none", text: "Not streaming in the US" });
    // The announced day has come but it isn't on a service: plain "not streaming".
    expect(showStatusLine({ streamNames: [], rentNames: [], soon: soon("2026-11-20", true) }).kind).toBe("none");
  });

  it("run line: full date once ended, otherwise the stored short wording", () => {
    const ended = { runLine: "Ended · Latest season Jun 25", status: "Ended", latestSeason: { airDate: "2026-06-25" } };
    expect(heroRunLine(ended)).toBe("Ended · Latest season Jun 25, 2026");
    expect(heroRunLine({ ...ended, status: "Canceled" })).toBe("Canceled · Latest season Jun 25, 2026");
    expect(heroRunLine({ runLine: "Season 6 premieres Dec 8", status: "Returning Series", latestSeason: { airDate: "2025-06-25" } })).toBe("Season 6 premieres Dec 8");
    expect(heroRunLine({ runLine: "Season 3 in production", status: "In Production", latestSeason: null })).toBe("Season 3 in production");
    expect(heroRunLine({ runLine: null, status: "Returning Series", latestSeason: null })).toBeNull();
  });

  it("seasons, episodes and status labels", () => {
    expect(seasonsSummary(5, 46)).toBe("5 seasons · 46 episodes");
    expect(seasonsSummary(1, 1)).toBe("1 season · 1 episode");
    expect(seasonsSummary(null, null)).toBeNull();
    expect(episodesLabel(60)).toBe("60 episodes");
    expect(statusLabel("Returning Series")).toBe("Returning series");
    expect(statusLabel("Ended")).toBe("Ended");
    expect(statusLabel(null)).toBeNull();
  });

  it("air dates: Premiered, latest season, next season / episode, final episode", () => {
    const base = { status: "Returning Series", firstAirDate: "2022-06-23", lastAirDate: "2025-06-25", latestSeason: { number: 4, airDate: "2025-06-25" }, nextSeason: null, nextEpisodeAirDate: null };
    expect(airDates(base)).toEqual([{ label: "Premiered", date: "2022-06-23" }, { label: "Season 4", date: "2025-06-25" }]);
    expect(airDates({ ...base, nextSeason: { number: 5, airDate: "2026-12-08" } }).at(-1)).toEqual({ label: "Season 5 premieres", date: "2026-12-08" });
    expect(airDates({ ...base, nextEpisodeAirDate: "2026-11-29" }).at(-1)).toEqual({ label: "Next episode", date: "2026-11-29" });
    expect(airDates({ ...base, status: "Ended" }).at(-1)).toEqual({ label: "Final episode", date: "2025-06-25" });
    expect(airDates({ ...base, status: "Canceled" }).at(-1)?.label).toBe("Canceled after");
    // A one-season show: no repeated "Season 1" next to Premiered.
    expect(airDates({ ...base, status: "Ended", firstAirDate: "2025-06-25", latestSeason: { number: 1, airDate: "2025-06-25" } }).map((c) => c.label)).toEqual(["Premiered", "Final episode"]);
  });
});

describe("TMDB show extras", () => {
  it("cast from aggregate credits with episode counts and top roles", () => {
    const x = parseShowExtras({
      homepage: "https://example.com",
      production_companies: [{ name: "FX Productions" }, { name: "A" }, { name: "B" }, { name: "C" }],
      aggregate_credits: {
        cast: [
          { id: 2, name: "Two", order: 1, total_episode_count: 8, roles: [{ character: "Minor", episode_count: 2 }, { character: "Major", episode_count: 6 }, { character: "Third", episode_count: 1 }] },
          { id: 1, name: "One", order: 0, total_episode_count: 46, profile_path: "/p.jpg", roles: [{ character: "Carmy", episode_count: 46 }] },
        ],
      },
      videos: { results: [{ key: "abcdefghijk", site: "YouTube", type: "Trailer" }] },
    });
    expect(x.cast.map((c) => [c.id, c.character, c.episodes, c.profilePath])).toEqual([[1, "Carmy", 46, "/p.jpg"], [2, "Major / Minor", 8, null]]);
    expect(x.studios).toEqual(["FX Productions", "A", "B"]);
    expect(x.homepage).toBe("https://example.com");
    expect(x.trailerKey).toBe("abcdefghijk");
    expect(parseShowExtras({})).toEqual({ cast: [], studios: [], homepage: null, trailerKey: null });
  });
});

describe("show data assembly + generalized cards (PGlite)", () => {
  const db = drizzle("memory://", { schema: s });
  beforeAll(async () => {
    await migrate(db as never, { migrationsFolder: "./drizzle" });
    await db.insert(s.shows).values({
      tmdbId: 10, name: "Severance", sortName: "severance", isListed: true, isAvailable: true, status: "Returning Series", firstAirDate: "2022-02-18", lastAirDate: "2025-03-21",
      numberOfSeasons: 2, numberOfEpisodes: 19, episodeRunTime: 50, contentRating: "TV-MA", latestSeasonNumber: 2, latestSeasonAirDate: "2025-01-17", nextSeasonNumber: 3, nextSeasonAirDate: "2027-01-10",
      posterColor: "#334455", createdBy: [{ id: 7, name: "Dan Erickson" }], networks: [{ id: 2552, name: "Apple TV+", logo: null, service: "apple-tv" }],
      seasons: [{ n: 1, airDate: "2022-02-18", episodes: 9 }, { n: 2, airDate: "2025-01-17", episodes: 10 }, { n: 3, airDate: "2027-01-10", episodes: 0 }],
    });
    await db.insert(s.showRatings).values({ showId: 10, rtCritic: 97, rtCriticCount: 120, imdbRating: 8.7, imdbVotes: 400000, metacritic: 83 });
  });
  const t = { minCritics: 20, minAudience: 500, minVotes: 1000 };

  it("the detail has everything the page prints", async () => {
    const d = (await getShowDetail(db, 10, t, { fetchIfMissing: false }))!;
    expect(d).toMatchObject({ name: "Severance", seasons: 2, episodes: 19, contentRating: "TV-MA", status: "Returning Series", episodeRunTime: 50 });
    expect(d.createdBy).toEqual([{ id: 7, name: "Dan Erickson" }]);
    expect(d.seasonList).toHaveLength(3);
    expect(d.nextSeason).toEqual({ number: 3, airDate: "2027-01-10" });
    expect(d.metacritic.value).toBe(83);
    expect(d.tomatometer).toMatchObject({ value: 97, faded: false });
    expect(d.runLine).toBe("Season 3 premieres Jan 10, 2027");
    expect(heroRunLine(d)).toBe(d.runLine); // still going: the stored wording
    expect(airDates(d).map((c) => c.label)).toEqual(["Premiered", "Season 2", "Season 3 premieres"]);
    expect(showThemeOf(d).vars["--accent"]).toBeTruthy();
    expect(await getShowDetail(db, 99999, t, { fetchIfMissing: false })).toBeNull();
  });

  it("a show renders on the same poster card as a movie (chip, scores, link to /tv/<id>), with the hover key of a show", async () => {
    const [show] = await getShowsByIds(db, [10], t);
    const html = renderToStaticMarkup(createElement(ShowCard, { show }));
    expect(html).toContain('href="/tv/10"');
    expect(html).toContain("S2 · Jan 17"); // the latest season's premiere is the chip
    expect(html).toContain("2 seasons");
    expect(html).toContain("97%");
    expect(html).toContain('data-preview="-10"'); // a show's key is negative: the hover host asks the show preview route
    expect(renderToStaticMarkup(createElement(ShowCard, { show, chip: { label: "TV" }, note: "Stopped Nov 26" }))).toMatch(/>TV<[\s\S]*Stopped Nov 26/);
    // The movie card is unchanged: links to /movie, keeps the preview hook.
    const movie = renderToStaticMarkup(
      createElement(MovieCard, { movie: { ...showAsMovie(show), title: "A Movie", tmdbId: 3 } }),
    );
    expect(movie).toContain('href="/movie/3"');
    expect(movie).toContain('data-preview="3"');
  });

  it("the movie-shaped twin keeps what lists sort and filter by", async () => {
    const [show] = await getShowsByIds(db, [10], t);
    const m = showAsMovie(show as ShowItem);
    expect(m).toMatchObject({ title: "Severance", runtime: 50, homeReleaseDate: "2022-02-18", tomatometer: { value: 97 } });
  });
});
