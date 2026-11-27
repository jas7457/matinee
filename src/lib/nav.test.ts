import { describe, expect, it } from "vitest";
import { BOTTOM_TABS, PRIMARY_TABS, SECTIONS, SIDE_COOKIE, homeHref, parseSide, readSide, sideCookie, sideOfTab, tabOfPath } from "./nav";
import { switchWhen } from "./when";

describe("which tab is current per route", () => {
  it.each([
    ["/", "movies"],
    ["/theaters", "movies"],
    ["/theaters?when=soon", "movies"],
    ["/movie/603", "movies"],
    ["/tv", "tv"],
    ["/tv/95396", "tv"],
    ["/search", "search"],
    ["/library", "library"],
    ["/library?type=tv&shelf=watched", "library"],
    ["/lists", "library"],
  ])("%s → %s", (path, tab) => {
    expect(tabOfPath(path)).toBe(tab);
  });

  it("pages that belong to neither side have no current tab", () => {
    for (const p of ["/person/525", "/u/sam", "/l/abc", "/friends", "/settings", "/notifications", "/sign-in", "/welcome", "/credits", "/privacy", "/terms", "/nope", "/movies", "/tvx"]) {
      expect(tabOfPath(p)).toBeNull();
    }
    expect(tabOfPath(null)).toBeNull();
    expect(tabOfPath(undefined)).toBeNull();
  });
});

describe("tabs", () => {
  it("the header has Movies, TV and Library", () => {
    expect(PRIMARY_TABS).toEqual([
      { key: "movies", label: "Movies", href: "/" },
      { key: "tv", label: "TV", href: "/tv" },
      { key: "library", label: "Library", href: "/library" },
    ]);
  });
  it("the phone bar is Movies · TV · Search · Library", () => {
    expect(BOTTOM_TABS.map((t) => [t.key, t.href])).toEqual([["movies", "/"], ["tv", "/tv"], ["search", "/search"], ["library", "/library"]]);
  });
});

describe("side cookie", () => {
  it("parses only the two known sides", () => {
    expect(parseSide("tv")).toBe("tv");
    expect(parseSide("movies")).toBe("movies");
    for (const v of ["", "TV", "anime", null, undefined, 1, "tv; Path=/"]) expect(parseSide(v)).toBeNull();
  });
  it("reads it out of a cookie string", () => {
    expect(readSide(`${SIDE_COOKIE}=tv`)).toBe("tv");
    expect(readSide(`a=1; ${SIDE_COOKIE}=movies; b=2`)).toBe("movies");
    expect(readSide(`a=1;${SIDE_COOKIE}=tv`)).toBe("tv");
    expect(readSide("")).toBeNull();
    expect(readSide("x_matinee_side=tv")).toBeNull();
    expect(readSide(`${SIDE_COOKIE}=bogus`)).toBeNull();
    expect(readSide(`matinee_prefs=%7B%7D; ${SIDE_COOKIE}=tv`)).toBe("tv");
  });
  it("writes a year-long, site-wide, same-site cookie that holds nothing but the side", () => {
    const c = sideCookie("tv");
    expect(c).toBe("matinee_side=tv; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(readSide(c)).toBe("tv");
  });
  it("Movies and TV pages set the side; other pages leave it alone", () => {
    expect(sideOfTab("movies")).toBe("movies");
    expect(sideOfTab("tv")).toBe("tv");
    expect(sideOfTab("search")).toBeNull();
    expect(sideOfTab("library")).toBeNull();
    expect(sideOfTab(null)).toBeNull();
  });
  it("the wordmark goes to the side you are on; `/` stays the movies home", () => {
    expect(homeHref("tv")).toBe("/tv");
    expect(homeHref("movies")).toBe("/");
    expect(homeHref(null)).toBe("/");
  });
});

describe("sections", () => {
  it("Movies: At home and In theaters; TV: Streaming only", () => {
    expect(SECTIONS.movies.map((s) => [s.label, s.href])).toEqual([["At home", "/"], ["In theaters", "/theaters"]]);
    expect(SECTIONS.tv.map((s) => [s.label, s.href])).toEqual([["Streaming", "/tv"]]);
  });
  it("the Now / Coming soon switch works for TV too and never writes settings into the URL", () => {
    expect(switchWhen({ genres: "18", sort: "popular" }, "soon", "tv")).toEqual({ genres: "18", when: "soon" });
    expect(switchWhen({ when: "soon", genres: "18" }, "now", "tv")).toEqual({ genres: "18" });
  });
});
