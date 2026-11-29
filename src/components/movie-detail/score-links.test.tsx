import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { scoreHref, scoreLinkLabel } from "../scores";
import { Ratings, SideRest } from "./cards";
import { ScoreRow } from "./score-row";

const view = (value: number | null, count = 500) => ({ value, count, faded: false });
const base = { tomatometer: view(92), popcornmeter: view(88), imdb: view(8.1), rtUrl: "/m/jaws", imdbId: "tt0073195" };
const side = {
  homeReleaseDate: "2026-01-02",
  usTheatricalDate: "2025-12-01",
  inTheaters: false,
  isAvailable: true,
  metacritic: { value: 88, count: 40 },
  letterboxd: { value: 4.3, count: 1000 },
  tmdb: { value: 80, count: 900 },
  imdbId: "tt0073195",
  rtUrl: "/m/jaws",
  tmdbId: 578,
};
const hrefs = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);

describe("the headline scores are the links", () => {
  it("scoreHref: both Rotten Tomatoes meters → the RT page, IMDb → the IMDb page, unknown → null", () => {
    expect(scoreHref("tomatometer", base)).toBe("https://www.rottentomatoes.com/m/jaws");
    expect(scoreHref("popcornmeter", base)).toBe("https://www.rottentomatoes.com/m/jaws");
    expect(scoreHref("imdb", base)).toBe("https://www.imdb.com/title/tt0073195/");
    expect(scoreHref("tomatometer", { rtUrl: null, imdbId: "tt1" })).toBeNull();
    expect(scoreHref("imdb", { rtUrl: "/m/x", imdbId: null })).toBeNull();
  });

  it("scoreLinkLabel names the source and the score", () => {
    expect(scoreLinkLabel({ key: "tomatometer", text: "92%" })).toBe("Rotten Tomatoes: 92% Tomatometer");
    expect(scoreLinkLabel({ key: "popcornmeter", text: "88%" })).toBe("Rotten Tomatoes: 88% Popcornmeter");
    expect(scoreLinkLabel({ key: "imdb", text: "8.1" })).toBe("IMDb: 8.1 rating");
  });

  it("ScoreRow: three new-tab links with accessible names, no tooltip attributes", () => {
    const html = renderToStaticMarkup(createElement(ScoreRow, { movie: base }));
    expect(hrefs(html)).toEqual(["https://www.rottentomatoes.com/m/jaws", "https://www.rottentomatoes.com/m/jaws", "https://www.imdb.com/title/tt0073195/"]);
    expect(html.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Rotten Tomatoes: 92% Tomatometer"');
    expect(html).toContain('aria-label="Rotten Tomatoes: 88% Popcornmeter"');
    expect(html).toContain('aria-label="IMDb: 8.1 rating"');
    expect(html).toContain("focus-visible:ring-2");
    expect(html).not.toContain("data-tip");
  });

  it("ScoreRow: a score whose page we don't know is plain text (no link), the others still link", () => {
    const html = renderToStaticMarkup(createElement(ScoreRow, { movie: { ...base, rtUrl: null } }));
    expect(hrefs(html)).toEqual(["https://www.imdb.com/title/tt0073195/"]);
    expect(html).toContain("92%");
    expect(html).toContain('role="img" aria-label="Rotten Tomatoes: 92% Tomatometer"');
    const none = renderToStaticMarkup(createElement(ScoreRow, { movie: { ...base, rtUrl: null, imdbId: null } }));
    expect(none).not.toContain("<a ");
  });
});

describe("the Ratings area and the sidebar", () => {
  it("Letterboxd links to the title's Letterboxd page; Metacritic has no stored URL, so it is plain; no TMDB score", () => {
    const html = renderToStaticMarkup(createElement(Ratings, { movie: side }));
    expect(hrefs(html)).toEqual(["https://letterboxd.com/imdb/tt0073195/"]);
    expect(html).toContain('aria-label="Letterboxd: 4.3 out of 5"');
    expect(html).toContain("Metacritic");
    expect(html).not.toContain("TMDB");
    // Letterboxd without an IMDb id: plain
    expect(renderToStaticMarkup(createElement(Ratings, { movie: { ...side, imdbId: null } }))).not.toContain("<a ");
  });

  it("a show has no Letterboxd value: only Metacritic (plain)", () => {
    const html = renderToStaticMarkup(createElement(Ratings, { movie: { metacritic: { value: 85, count: null }, imdbId: "tt1" } }));
    expect(html).toContain("Metacritic");
    expect(html).not.toContain("<a ");
  });

  it("SideRest has no Links section, no Official site, no TMDB link; the JustWatch credit stays", () => {
    const html = renderToStaticMarkup(createElement(SideRest, { movie: side }));
    expect(html).not.toContain(">Links<");
    expect(html).not.toContain("Official site");
    expect(html).not.toContain("themoviedb.org");
    expect(html).not.toContain("TMDB");
    expect(html).toContain("justwatch.com");
    expect(html).toContain("Streaming data provided by");
  });
});
