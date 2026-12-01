/** Dates borrowed from the reference country are marked for everybody outside it (docs/country-plan.md §4.2); never for the reference country itself. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { cardUsesFallback, fallbackFootnote, fallbackSuffix } from "@/lib/date-fallback";
import { heroStatusText, releaseStatus } from "@/lib/movie-status";
import type { MovieItem } from "@/lib/movies-query";
import { showStatusLine } from "@/lib/show-status";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({}));
vi.mock("@/app/country-actions", () => ({ setCountryAction: async () => ({ ok: true, country: "CA" }) }));
vi.mock("./hover-preview/host", () => ({ HoverPreviewHost: () => null }));

import { CountryField } from "./account/country-field";
import { CountrySwitch } from "./country-switch";
import { WhereToWatch, SideRest } from "./movie-detail/cards";
import { MovieCard } from "./movie-card";

const none = { value: null, count: null, faded: false };
const movie = (o: Partial<MovieItem> = {}): MovieItem => ({
  tmdbId: 1, title: "Dune", posterPath: null, backdropPath: null, posterColor: null, trailerKey: null, overview: null, runtime: 155,
  usTheatricalDate: null, homeReleaseDate: "2026-03-01", homeFallback: false, homeLabel: "Mar 1", theatersLabel: "", atHome: true, genres: [],
  tomatometer: none, popcornmeter: none, imdb: none, where: [], ...o,
});
const soon = (fallback: boolean, kind: "home" | "theaters" = "home") => ({ kind, date: "2026-12-05", chip: "Dec 5", out: false, outText: null, service: null, fallback });

describe("poster cards", () => {
  it("a borrowed home date gets an asterisk, screen-reader text and the marker the footnote waits for", () => {
    const html = renderToStaticMarkup(createElement(MovieCard, { movie: movie({ homeFallback: true }) }));
    expect(html).toContain("Mar 1");
    expect(html).toContain("data-date-fallback");
    expect(html).toContain('<span aria-hidden="true">*</span>');
    expect(html).toContain('<span class="sr-only"> (US date)</span>');
  });
  it("the country's own date, and a US viewer's, have no marker at all", () => {
    const html = renderToStaticMarkup(createElement(MovieCard, { movie: movie({ homeFallback: false }) }));
    expect(html).not.toContain("data-date-fallback");
    expect(html).not.toContain("US date");
    expect(html).not.toContain(">*<");
  });
  it("Coming soon at home marks a borrowed announced date (chip and the date line); a theatrical date is never a fallback", () => {
    const home = renderToStaticMarkup(createElement(MovieCard, { movie: movie({ soon: soon(true) }) }));
    expect(home.match(/data-date-fallback/g)).toHaveLength(2);
    expect(home).toContain("Digital · Dec 5");
    const theaters = renderToStaticMarkup(createElement(MovieCard, { movie: movie({ soon: soon(false, "theaters") }), scope: "theaters" }));
    expect(theaters).not.toContain("data-date-fallback");
  });
  it("a replaced chip (watchlist \"Now streaming\") is not a date: no marker", () => {
    expect(renderToStaticMarkup(createElement(MovieCard, { movie: movie({ homeFallback: true }), chip: { label: "Now streaming" } }))).not.toContain("data-date-fallback");
  });
  it("cardUsesFallback follows what the card shows", () => {
    expect(cardUsesFallback({ homeFallback: true })).toBe(true);
    expect(cardUsesFallback({ homeFallback: true }, "theaters")).toBe(false);
    expect(cardUsesFallback({ homeFallback: true, soon: { kind: "theaters", fallback: false } })).toBe(false);
    expect(cardUsesFallback({ homeFallback: false, soon: { kind: "home", fallback: true } })).toBe(true);
  });
});

describe("the footnote and the movie page", () => {
  it("the footnote names both countries, and there is none for the reference country", () => {
    expect(fallbackFootnote("CA")).toBe("* US date: no Canadian date announced yet");
    expect(fallbackFootnote("US")).toBeNull();
    expect(fallbackSuffix()).toBe(" (US date)");
  });
  it("the hero line says '(US date)' on a borrowed date and names the viewer's country when nothing streams", () => {
    const base = { offerTypes: [], usTheatricalDate: null, usDigitalDate: "2026-12-05", usPhysicalDate: null, today: "2026-11-30" };
    expect(heroStatusText(releaseStatus({ ...base, homeFallback: true }), "CA")).toBe("Digital Dec 5 (US date)");
    expect(heroStatusText(releaseStatus({ ...base, homeFallback: false }), "CA")).toBe("Digital Dec 5");
    expect(heroStatusText({ kind: "none" }, "CA")).toBe("Not streaming in Canada");
    expect(heroStatusText({ kind: "none" })).toBe("Not streaming in the US");
    expect(showStatusLine({ streamNames: [], rentNames: [], soon: null, country: "CA" }).text).toBe("Not streaming in Canada");
  });
  it("Where to watch: a borrowed 'coming to home' date is marked; the empty text names the country", () => {
    const future = "2999-01-01";
    const marked = renderToStaticMarkup(createElement(WhereToWatch, { where: [], homeDate: future, homeFallback: true, country: "CA" }));
    expect(marked).toContain("Coming to home on");
    expect(marked).toContain("(US date)");
    expect(renderToStaticMarkup(createElement(WhereToWatch, { where: [], homeDate: future, country: "CA" }))).not.toContain("US date");
    expect(renderToStaticMarkup(createElement(WhereToWatch, { where: [], homeDate: null, country: "CA" }))).toContain("Not available on any service in Canada right now.");
  });
  it("the Release section labels a borrowed home date", () => {
    const m = { homeReleaseDate: "2026-03-01", usTheatricalDate: "2026-01-10", inTheaters: false, isAvailable: true, metacritic: { value: null, count: null }, letterboxd: { value: null, count: null }, imdbId: null };
    expect(renderToStaticMarkup(createElement(SideRest, { movie: { ...m, homeDateFallback: true } }))).toContain("US date");
    expect(renderToStaticMarkup(createElement(SideRest, { movie: { ...m, homeDateFallback: false } }))).not.toContain("US date");
    // No theatrical date of its own and a borrowed home date: nothing claims "Straight to streaming".
    expect(renderToStaticMarkup(createElement(SideRest, { movie: { ...m, usTheatricalDate: null, homeDateFallback: true } }))).not.toContain("Straight to streaming");
    expect(renderToStaticMarkup(createElement(SideRest, { movie: { ...m, usTheatricalDate: null, homeDateFallback: false } }))).toContain("Straight to streaming");
    // The film played in US theaters (TMDB has no theatrical date for this country): "Straight to streaming" would be false.
    expect(renderToStaticMarkup(createElement(SideRest, { movie: { ...m, usTheatricalDate: null, homeDateFallback: false, theatricalElsewhere: true } }))).not.toContain("Straight to streaming");
  });
});

describe("the country controls", () => {
  const two = [{ code: "US" as const, name: "United States" }, { code: "CA" as const, name: "Canada" }];
  it("Settings: a labelled radio group with the current country checked; nothing while there is only one choice", () => {
    const html = renderToStaticMarkup(createElement(CountryField, { value: "CA", countries: two }));
    expect(html).toContain('id="country"');
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/aria-checked="true"[^>]*>Canada</);
    expect(html).toMatch(/aria-checked="false"[^>]*>United States</);
    expect(renderToStaticMarkup(createElement(CountryField, { value: "US", countries: two.slice(0, 1) }))).toBe("");
  });
  it("Footer: a labelled select", () => {
    const html = renderToStaticMarkup(createElement(CountrySwitch, { value: "CA", countries: two }));
    expect(html).toContain('for="footer-country"');
    expect(html).toMatch(/<option value="CA" selected/);
  });
});
