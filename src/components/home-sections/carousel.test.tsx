import { readFileSync } from "node:fs";
import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ALL_ON, type SectionData } from "@/lib/home-sections";

vi.mock("@/app/sections-actions", () => ({ setHomeSectionsAction: vi.fn() }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/home-sections-data", () => ({ loadSections: vi.fn() }));
vi.mock("@/lib/home-sections-cache", () => ({ cachedPublicSections: vi.fn(), cachedSeedSimilarIds: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

import { Carousel } from "./carousel";
import { CarouselSkeleton } from "./skeleton";
import { HomeSections } from "./slot";
import { DEFAULT_FILTERS } from "@/lib/movie-filters";

const item = (id: number, o: Partial<SectionData["items"][number]> = {}) => ({ key: `m${id}`, media: "movie" as const, id, title: `Movie ${id}`, posterPath: `/p${id}.jpg`, score: { key: "tomatometer" as const, text: "94%", value: 94 }, meta: "Netflix", logo: { name: "Netflix", path: "/n.jpg" }, ...o });
const sec = (key: SectionData["key"], tab: string, n = 3, o: Partial<SectionData["items"][number]> = {}): SectionData => ({ key, tab, items: Array.from({ length: n }, (_, i) => item(i + 1, o)) });
const html = (sections: SectionData[], prefs = ALL_ON, signedIn = true) => renderToStaticMarkup(<Carousel sections={sections} signedIn={signedIn} prefs={prefs} />);

describe("the For you carousel", () => {
  it("tabs for each section, the first selected; tiles are links with the poster, title, score and line", () => {
    const m = html([sec("trending", "Trending this week", 3, { rank: 1 }), sec("because", "Because you liked Dune")]);
    expect(m).toContain('role="tablist"');
    expect(m).toMatch(/aria-selected="true"[^>]*>Trending this week</);
    expect(m).toMatch(/aria-selected="false"[^>]*>Because you liked Dune</);
    expect(m).toContain('href="/movie/1"');
    expect(m).toContain('data-preview="1"');
    expect(m).toContain("Movie 2");
    expect(m).toContain("94%");
    expect(m).toContain("#1");
    expect(m).toContain("/p3.jpg");
  });

  it("one section: a plain title instead of tabs", () => {
    const m = html([sec("popular", "Popular right now")]);
    expect(m).not.toContain('role="tablist"');
    expect(m).toContain("<h2");
    expect(m).toContain("Popular right now");
  });

  it("shows link to /tv/<id>, keyed as shows for the hover peek (negative id)", () => {
    const m = html([sec("trending", "Trending this week", 3, { media: "tv" })]);
    expect(m).toContain('href="/tv/1"');
    expect(m).toContain('data-preview="-1"');
  });

  it("a section the visitor switched off isn't drawn; no section left = nothing at all", () => {
    const m = html([sec("trending", "Trending this week"), sec("popular", "Popular right now")], { ...ALL_ON, trending: false });
    expect(m).not.toContain("Trending this week");
    expect(m).toContain("Popular right now");
    expect(html([sec("trending", "Trending this week")], { ...ALL_ON, trending: false })).toBe("");
  });

  it("hide ✕ is there (named for the tab); the Settings gear only for a signed-in visitor", () => {
    const m = html([sec("trending", "Trending this week"), sec("popular", "Popular right now")]);
    expect(m).toContain('aria-label="Hide Trending this week"');
    expect(m).toContain('href="/settings/home"');
    expect(html([sec("trending", "Trending this week")], ALL_ON, false)).not.toContain("/settings/home");
  });

  it("the skeleton has the same tile geometry as the tiles (so the page doesn't jump)", () => {
    const tile = html([sec("trending", "Trending this week")]).match(/w-\[27vw\][^"]*/)?.[0];
    expect(tile).toBeTruthy();
    expect(renderToStaticMarkup(<CarouselSkeleton />)).toContain(tile!);
  });
});

describe("the pages' own loading fallbacks", () => {
  // The carousel is on by default, so each page's Suspense fallback must hold its skeleton, or the filter bar and the list jump down when Results streams in.
  const fn = (file: string, name: string) => {
    const src = readFileSync(file, "utf8");
    const at = src.indexOf(`function ${name}(`);
    expect(at).toBeGreaterThan(-1);
    return src.slice(at);
  };
  it.each([
    ["src/app/page.tsx", "HomeSkeleton"],
    ["src/app/theaters/page.tsx", "TheatersSkeleton"],
    ["src/app/tv/page.tsx", "TvSkeleton"],
  ])("%s: %s draws <CarouselSkeleton /> under the filter bar (before the list)", (file, name) => {
    const body = fn(file, name);
    const bar = body.indexOf('className="border-y border-line"');
    const sk = body.indexOf("<CarouselSkeleton />");
    const list = body.indexOf('<div className="wrap mt-9">');
    expect(bar).toBeGreaterThan(-1);
    expect(sk).toBeGreaterThan(bar);
    expect(sk).toBeLessThan(list);
  });
  it("the skeleton lives in a file without \"use client\" (server components draw it)", () => {
    expect(readFileSync("src/components/home-sections/skeleton.tsx", "utf8")).not.toMatch(/^"use client"/m);
  });
});

describe("HomeSections (the slot under the filter bar)", () => {
  const page = { scope: "home" as const, filters: DEFAULT_FILTERS };
  it("Coming soon never has it", () => {
    expect(HomeSections({ page, prefs: ALL_ON, userId: "u", country: "US", soon: true })).toBeNull();
  });
  it("carousel switched off, or nothing that can apply, renders nothing at all (no skeleton)", () => {
    expect(HomeSections({ page, prefs: { ...ALL_ON, carousel: false }, userId: "u", country: "US", soon: false })).toBeNull();
    expect(HomeSections({ page, prefs: { ...ALL_ON, trending: false, popular: false }, userId: null, country: "US", soon: false })).toBeNull(); // signed out: only personal ones left
    expect(isValidElement(HomeSections({ page, prefs: { ...ALL_ON, trending: false, popular: false }, userId: "u", country: "US", soon: false }))).toBe(true);
  });
  it("otherwise it is a Suspense boundary of its own", () => {
    expect(isValidElement(HomeSections({ page, prefs: ALL_ON, userId: null, country: "US", soon: false }))).toBe(true);
  });
});
