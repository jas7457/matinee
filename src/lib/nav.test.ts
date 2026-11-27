import { describe, expect, it } from "vitest";
import { BOTTOM_TABS, PRIMARY_TABS, SECTIONS, sideOfTab, tabOfPath } from "./nav";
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

describe("wordmark", () => {
  it("there is no remembered side: sideOfTab only maps Movies / TV tabs", () => {
    expect(sideOfTab("movies")).toBe("movies");
    expect(sideOfTab("tv")).toBe("tv");
    expect(sideOfTab("library")).toBeNull();
    expect(sideOfTab(null)).toBeNull();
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
