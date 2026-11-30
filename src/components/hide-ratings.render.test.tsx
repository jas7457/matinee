/**
 * Render guard of "Hide ratings": with the setting on, none of the score UI is drawn: not on a poster card, not in the movie / show page's
 * score row and Ratings area, not as IMDb episode ratings or averages, not in the sort menu, the filter bar or the activity toolbar. (The data
 * layer already leaves the numbers out, see lib/hide-ratings.guard.test.ts; this checks what is drawn from it, and the menus' own lists.)
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseActivityParams, type ActivityBase } from "@/lib/activity-view";
import { HIDDEN_SCORE, REVIEWS_HIDDEN_TEXT } from "@/lib/hide-ratings";
import type { MovieItem } from "@/lib/movies-query";
import type { ShowItem } from "@/lib/shows-query";
import type { EpisodeUI, SeasonUI, TrackingData } from "@/lib/tv-ui";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({ saveDefaults: async () => {}, rateTitle: async () => ({ ok: true }), reviewTitle: async () => ({ ok: true }), removeTitleAction: async () => ({ ok: true }), setTitleStatus: async () => ({ ok: true }) }));
vi.mock("@/app/tv-actions", () => ({ clearShowProgressAction: async () => ({ ok: true }) }));
vi.mock("@/app/view-actions", () => ({ saveViewAction: async () => ({ ok: false }), pinViewAction: async () => ({ ok: false }), renameViewAction: async () => ({ ok: false }), updateViewAction: async () => ({ ok: false }), deleteViewAction: async () => ({ ok: false }), moveViewAction: async () => ({ ok: false }), markViewSeenAction: async () => ({ ok: false }) }));
vi.mock("./hover-preview/host", () => ({ HoverPreviewHost: () => null }));

import { ActivityToolbar } from "./activity/activity-toolbar";
import { Controls } from "./filters/controls";
import { SortPop } from "./filters/filter-popovers";
import { FiltersProvider, type FilterScope } from "./filters-provider";
import { Ratings } from "./movie-detail/cards";
import { ScoreRow } from "./movie-detail/score-row";
import { MovieCard } from "./movie-card";
import { SeasonsSection } from "./show-detail/seasons";
import { FriendsOnTitle } from "./social/friends-on-title";
import { ShowCard } from "./show-card";
import { TitlesProvider } from "./titles-provider";

const live = (value: number, count = 900) => ({ value, count, faded: false });
const hidden = HIDDEN_SCORE;
const movie = (scores: "live" | "hidden"): MovieItem => ({
  tmdbId: 1, title: "Dune", posterPath: null, backdropPath: null, posterColor: null, trailerKey: null, overview: null, runtime: 155, usTheatricalDate: "2026-01-01", homeReleaseDate: "2026-03-01", homeFallback: false, homeLabel: "Mar 1", theatersLabel: "Opened Jan 1",
  atHome: true, genres: ["Sci-Fi"], where: [],
  ...(scores === "live" ? { tomatometer: live(92), popcornmeter: live(88), imdb: live(8.3) } : { tomatometer: hidden, popcornmeter: hidden, imdb: hidden }),
});
const show = (scores: "live" | "hidden"): ShowItem =>
  ({ tmdbId: 2, name: "Severance", posterPath: null, backdropPath: null, posterColor: null, trailerKey: null, overview: null, years: "2022–", chip: "Jan 1", sub: "2 seasons", genres: [], where: [], soon: null, firstAirDate: "2022-02-18", status: "Returning Series", ...(scores === "live" ? { tomatometer: live(97), popcornmeter: live(91), imdb: live(8.7) } : { tomatometer: hidden, popcornmeter: hidden, imdb: hidden }) }) as unknown as ShowItem;

const SCORE_WORDS = /Tomatometer|Popcornmeter|IMDb|No scores yet|Rotten Tomatoes|Metacritic|Letterboxd/;

describe("poster cards", () => {
  it("a movie card draws its score strip with ratings on, and nothing at all with them hidden (not even 'No scores yet')", () => {
    const on = renderToStaticMarkup(createElement(MovieCard, { movie: movie("live") }));
    expect(on).toContain("Tomatometer 92%");
    expect(on).toContain("bg-bg/90"); // the strip
    const off = renderToStaticMarkup(createElement(MovieCard, { movie: movie("hidden") }));
    expect(off).not.toMatch(SCORE_WORDS);
    expect(off).not.toContain("bg-bg/90");
    expect(off).not.toMatch(/92|88|8\.3/);
    expect(off).toContain("Dune");
  });
  it("a show card, too", () => {
    expect(renderToStaticMarkup(createElement(ShowCard, { show: show("live") }))).toContain("Tomatometer 97%");
    const off = renderToStaticMarkup(createElement(ShowCard, { show: show("hidden") }));
    expect(off).not.toMatch(SCORE_WORDS);
    expect(off).not.toContain("bg-bg/90");
    expect(off).toContain("Severance");
  });
});

describe("the movie / show page", () => {
  it("score row: nothing when hidden", () => {
    const on = renderToStaticMarkup(createElement(ScoreRow, { movie: { ...movie("live"), rtUrl: "/m/dune", imdbId: "tt1160419" } }));
    expect(on).toContain("Rotten Tomatoes");
    expect(renderToStaticMarkup(createElement(ScoreRow, { movie: { ...movie("hidden"), rtUrl: null, imdbId: "tt1160419" } }))).toBe("");
  });
  it("the Ratings area (Metacritic, Letterboxd) has nothing to draw once the numbers are gone", () => {
    expect(renderToStaticMarkup(createElement(Ratings, { movie: { metacritic: { value: 77, count: 30 }, letterboxd: { value: 4.1, count: 900 } } }))).toContain("Metacritic");
    expect(renderToStaticMarkup(createElement(Ratings, { movie: { metacritic: { value: null, count: null }, letterboxd: { value: null, count: null } } }))).toBe("");
  });
  it("Friends: shelves only, no stars, and the quiet line says why", () => {
    const entries = [{ handle: "sam", name: "Sam", image: null, status: "watched" as const, rating: null, review: null, reviewAt: null }];
    const h = renderToStaticMarkup(createElement(FriendsOnTitle, { entries, average: null, reviewsHidden: true }));
    expect(h).toContain("Sam");
    expect(h).toContain(REVIEWS_HIDDEN_TEXT);
    expect(h).not.toMatch(/★|average/);
    expect(renderToStaticMarkup(createElement(FriendsOnTitle, { entries, average: null }))).not.toContain(REVIEWS_HIDDEN_TEXT);
  });
});

const season = (n: number, over: Partial<SeasonUI> = {}): SeasonUI => ({ season: n, name: `Season ${n}`, airDate: "2022-02-18", total: 3, aired: 3, watched: 0, pct: 0, complete: false, upcoming: false, rating: null, ...over });
const data = (seasons: SeasonUI[]): TrackingData => ({ showId: 1, ended: false, shelf: null, hasEpisodes: true, seasons, specials: null, aired: 3, watched: 0, started: false, caughtUp: false, complete: false, assumed: false, upNext: null, nextDrop: null });
const ep = (n: number, over: Partial<EpisodeUI> = {}): EpisodeUI => ({ season: 1, episode: n, name: `Episode ${n}`, airDate: "2022-02-18", runtime: 52, stillPath: null, overview: null, aired: true, watched: false, ...over });
const seasons = (d: TrackingData, eps: EpisodeUI[], hide: boolean) =>
  renderToStaticMarkup(
    createElement(TitlesProvider as never, { initial: {}, signedIn: true, hideRatings: hide }, createElement(SeasonsSection, { initial: d, initialSeason: 1, initialEpisodes: { 1: eps } })),
  );

describe("TV page: episode ratings and season averages", () => {
  it("shown with ratings on; with them hidden the server sends none, nothing IMDb is drawn and a quiet line stands in", () => {
    const on = seasons(data([season(1, { imdbAvg: 8.6 })]), [ep(1, { imdbRating: 9.1, imdbId: "tt1" })], false);
    expect(on).toContain("IMDb rating 9.1");
    expect(on).toContain("IMDb average 8.6");
    expect(on).not.toContain(REVIEWS_HIDDEN_TEXT);
    // what the data layer hands the browser for this user: no imdbRating / imdbAvg / friendAvg / review counts
    const off = seasons(data([season(1, { imdbAvg: null, friendAvg: null, reviews: null })]), [ep(1, { imdbRating: null, imdbId: null, reviews: null }), ep(2)], true);
    expect(off).not.toMatch(/IMDb|Friends’ average|friend review/);
    expect(off).toContain(REVIEWS_HIDDEN_TEXT);
    expect(off).toContain("Episode 1");
  });
});

const options = { services: [], genres: [{ id: 27, name: "Horror", movieCount: 3 }], languages: [] };
const provider = (scope: FilterScope, hide: boolean, child: ReturnType<typeof createElement>, url: Record<string, string> = {}) =>
  renderToStaticMarkup(createElement(FiltersProvider as never, { scope, options, defaults: {}, url, total: 5, otherLanguages: 0, signedIn: true, hideRatings: hide, views: [], viewSummaries: {} }, child));
const radios = (h: string) => [...h.matchAll(/role="radio"[^>]*>.*?<span class="flex-1">([^<]+)<\/span>/g)].map((m) => m[1]);

describe("sort menu and filter bar", () => {
  it("the sort menu lists no score sort, on every page; Most popular stays", () => {
    for (const scope of ["home", "theaters", "tv"] as const) {
      const on = radios(provider(scope, false, createElement(SortPop, { onPick: () => {} })));
      const off = radios(provider(scope, true, createElement(SortPop, { onPick: () => {} })));
      expect(on.some((l) => /Tomatometer|Popcornmeter|IMDb/.test(l)), scope).toBe(true);
      expect(off.some((l) => /Tomatometer|Popcornmeter|IMDb/.test(l)), scope).toBe(false);
      expect(off.length).toBeGreaterThan(0);
    }
    expect(radios(provider("tv", true, createElement(SortPop, { onPick: () => {} })))).toContain("Most popular");
    expect(radios(provider("theaters", true, createElement(SortPop, { onPick: () => {} })))).toContain("Most popular");
  });
  it("the filter bar has no Score pill (and a URL score filter doesn't light anything up)", () => {
    const on = provider("home", false, createElement(Controls));
    expect(on).toContain('aria-label="Minimum scores: ');
    const off = provider("home", true, createElement(Controls));
    expect(off).not.toContain("Minimum scores");
    expect(off).toContain('aria-label="Genre: ');
  });
  it("the sort pill never names a score sort (a stale URL falls back)", () => {
    expect(provider("home", true, createElement(Controls), { sort: "imdb" })).toContain("Sort by: Newest");
  });
});

describe("the activity toolbar", () => {
  const base: ActivityBase = { path: "/u/sam", defaultShelf: "watched" };
  const html = (isSelf: boolean, hide: boolean, q: Record<string, string> = {}) =>
    renderToStaticMarkup(createElement(ActivityToolbar, { base, params: parseActivityParams(q, "watched", { hideRatings: hide, self: isSelf }), genres: [], total: 3, size: 3, unit: "titles", isSelf, hideRatings: hide, lead: null }));
  it("somebody else's shelves: no Rating filter pill when ratings are hidden", () => {
    expect(html(false, false)).toContain("Rating: Rating");
    expect(html(false, true)).not.toContain("Rating: ");
  });
  it("my own: my Rating filter stays; a score sort in the URL shows the default", () => {
    expect(html(true, true)).toContain("Rating: Rating");
    expect(html(true, true, { sort: "imdb" })).toContain("Sort by: Recently updated");
  });
});
