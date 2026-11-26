import { afterEach, describe, expect, it, vi } from "vitest";
import { SECTIONS, SIDE_COOKIE, bottomTabs, homeHref, parseSide, primaryTabs, readSide, showPrimaryNav, sideCookie, sideOfTab, tabOfPath } from "./nav";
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
  ])("%s → %s", (path, tab) => {
    expect(tabOfPath(path)).toBe(tab);
  });

  it("pages that belong to neither side have no current tab", () => {
    for (const p of ["/person/525", "/u/sam", "/lists", "/l/abc", "/friends", "/settings", "/notifications", "/sign-in", "/welcome", "/credits", "/privacy", "/terms", "/nope", "/movies", "/tvx"]) {
      expect(tabOfPath(p)).toBeNull();
    }
    expect(tabOfPath(null)).toBeNull();
    expect(tabOfPath(undefined)).toBeNull();
  });

  it("without the TV side, /tv is not a tab", () => {
    expect(tabOfPath("/tv", false)).toBeNull();
    expect(tabOfPath("/tv/1", false)).toBeNull();
    expect(tabOfPath("/theaters", false)).toBe("movies");
  });
});

describe("TV flag", () => {
  it("off: header has only Movies (so no tabs shown), bottom bar is Movies · Search · Library", () => {
    expect(primaryTabs(false).map((t) => t.key)).toEqual(["movies"]);
    expect(showPrimaryNav(false)).toBe(false);
    expect(bottomTabs(false).map((t) => t.key)).toEqual(["movies", "search", "library"]);
    expect(bottomTabs(false).some((t) => t.href.startsWith("/tv"))).toBe(false);
  });
  it("on: Movies and TV in the header, Movies · TV · Search · Library on a phone", () => {
    expect(primaryTabs(true)).toEqual([
      { key: "movies", label: "Movies", href: "/" },
      { key: "tv", label: "TV", href: "/tv" },
    ]);
    expect(showPrimaryNav(true)).toBe(true);
    expect(bottomTabs(true).map((t) => [t.key, t.href])).toEqual([["movies", "/"], ["tv", "/tv"], ["search", "/search"], ["library", "/library"]]);
  });
  it("is on by default; only NEXT_PUBLIC_TV_ENABLED=0 (exactly) turns it off", async () => {
    const load = async (v: string | undefined) => {
      vi.resetModules();
      if (v === undefined) vi.unstubAllEnvs();
      else vi.stubEnv("NEXT_PUBLIC_TV_ENABLED", v);
      return (await import("./features")).TV_ENABLED;
    };
    expect(await load(undefined)).toBe(true);
    expect(await load("")).toBe(true);
    expect(await load("1")).toBe(true);
    expect(await load("true")).toBe(true);
    expect(await load("0")).toBe(false);
  });
  afterEach(() => vi.unstubAllEnvs());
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
    expect(homeHref("tv", true)).toBe("/tv");
    expect(homeHref("movies", true)).toBe("/");
    expect(homeHref(null, true)).toBe("/");
    // Without the TV side a leftover cookie changes nothing.
    expect(homeHref("tv", false)).toBe("/");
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
