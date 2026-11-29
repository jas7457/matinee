import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HERO_BACKDROP } from "@/lib/hero-backdrop";
import { HeroBackdrop } from "./hero-backdrop";

describe("HeroBackdrop", () => {
  const html = renderToStaticMarkup(createElement(HeroBackdrop, { backdropPath: "/a.jpg" }));
  it("renders nothing without a backdrop (the hero keeps its plain gradient)", () => {
    expect(renderToStaticMarkup(createElement(HeroBackdrop, { backdropPath: null }))).toBe("");
  });
  it("renders one aria-hidden fixed layer holding three copies of the SAME image (one download): ambient, hero-crop blurred band, sharp", () => {
    expect(html).toContain('class="hero-bd"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('class="hero-bd-soft"');
    expect(html).toContain('class="hero-bd-band"');
    expect(html).toContain('class="hero-bd-sharp"');
    const srcs = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
    expect(srcs).toEqual(["https://image.tmdb.org/t/p/w1280/a.jpg", "https://image.tmdb.org/t/p/w1280/a.jpg", "https://image.tmdb.org/t/p/w1280/a.jpg"]);
    // bottom to top: the ambient copy, the middle step (the hero's own crop, blurred: no ghost on phones), the sharp hero copy
    expect(html.indexOf("hero-bd-soft")).toBeLessThan(html.indexOf("hero-bd-band"));
    expect(html.indexOf("hero-bd-band")).toBeLessThan(html.indexOf("hero-bd-sharp"));
  });
  it("the poster wash is part of the same fixed layer family (a fixed sibling UNDER the artwork), so it can't slide against the image", () => {
    const withWash = renderToStaticMarkup(createElement(HeroBackdrop, { backdropPath: "/a.jpg", posterPath: "/p.jpg" }));
    expect(withWash).toContain("hero-wash");
    expect(withWash).toContain("https://image.tmdb.org/t/p/w342/p.jpg");
    expect(withWash.indexOf("hero-wash")).toBeLessThan(withWash.indexOf('class="hero-bd"'));
    expect(withWash.match(/hero-wash/g)).toHaveLength(1);
  });
  it("carries the end-state numbers as CSS variables, and has no links", () => {
    expect(html).toContain(`--bd-strength:${HERO_BACKDROP.strength}`);
    expect(html).toContain(`--bd-blur:${HERO_BACKDROP.blur}px`);
    expect(html).not.toContain("<a ");
  });
});
