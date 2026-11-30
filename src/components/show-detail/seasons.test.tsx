// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { EpisodeUI, SeasonUI, TrackingData } from "@/lib/tv-ui";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/tv/1" }));
vi.mock("@/app/tv-actions", () => ({}));

import { SeasonsSection } from "./seasons";

const season = (n: number, over: Partial<SeasonUI> = {}): SeasonUI => ({ season: n, name: `Season ${n}`, airDate: "2022-02-18", total: 3, aired: 3, watched: 0, pct: 0, complete: false, upcoming: false, rating: null, ...over });
const data = (seasons: SeasonUI[]): TrackingData => ({ showId: 1, ended: false, shelf: null, hasEpisodes: true, seasons, specials: null, aired: 6, watched: 0, started: false, caughtUp: false, complete: false, assumed: false, upNext: null, nextDrop: null });
const ep = (n: number, over: Partial<EpisodeUI> = {}): EpisodeUI => ({ season: 1, episode: n, name: `Episode ${n}`, airDate: "2022-02-18", runtime: 52, stillPath: null, overview: null, aired: true, watched: false, ...over });
const render = (d: TrackingData, open: number | null, episodes: EpisodeUI[]) => renderToStaticMarkup(<SeasonsSection initial={d} initialSeason={open} initialEpisodes={open === null ? {} : { [open]: episodes }} />);

describe("IMDb ratings on the show page", () => {
  it("an episode shows the IMDb mark and the rating, linked to its IMDb page", () => {
    const html = render(data([season(1)]), 1, [ep(1, { imdbRating: 8.7, imdbId: "tt11280794" }), ep(2, { imdbRating: 9, imdbId: null }), ep(3)]);
    expect(html).toContain('href="https://www.imdb.com/title/tt11280794/"');
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('aria-label="S1 E1: IMDb rating 8.7 (opens in a new tab)"');
    expect(html).toContain(">8.7<");
    expect(html).toContain('aria-label="S1 E2: IMDb rating 9.0"'); // no id → plain text, one decimal
    expect(html).toContain(">9.0<");
    expect(html.match(/IMDb rating/g)).toHaveLength(2); // the unrated episode shows nothing
    expect(html.match(/href="https:\/\/www\.imdb\.com/g)).toHaveLength(1);
    expect(html).not.toContain("data-tip");
  });

  it("a hostile id is never a link", () => {
    const html = render(data([season(1)]), 1, [ep(1, { imdbRating: 8, imdbId: "javascript:alert(1)" })]);
    expect(html).not.toContain("javascript:");
    expect(html).toContain('aria-label="S1 E1: IMDb rating 8.0"');
  });

  it("the season row shows 'avg 8.6' only when there is an average, also without tracking", () => {
    const html = render(data([season(1, { imdbAvg: 8.6 }), season(2, { imdbAvg: null })]), null, []);
    expect(html).toContain('aria-label="Season 1: IMDb average 8.6"');
    expect(html).toContain("avg");
    expect(html.match(/IMDb average/g)).toHaveLength(1);
  });

  it("an upcoming season has no average; the average joins the other stats with a dot", () => {
    const html = render(data([season(1, { imdbAvg: 8.6, friendAvg: { stars: 4, count: 2 } }), season(2, { upcoming: true, aired: 0, airDate: "2999-01-01", imdbAvg: 9 })]), null, []);
    expect(html).toMatch(/Friends’ average 4★<\/span><span> · <span role="img" aria-label="Season 1: IMDb average 8\.6"/);
    expect(html.match(/IMDb average/g)).toHaveLength(1);
  });
});
