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
  it("renders one aria-hidden fixed layer holding a sharp and a blurred copy of the SAME image (one download, same framing)", () => {
    expect(html).toContain('class="hero-bd"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('class="hero-bd-soft"');
    expect(html).toContain('class="hero-bd-sharp"');
    const srcs = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
    expect(srcs).toEqual(["https://image.tmdb.org/t/p/w1280/a.jpg", "https://image.tmdb.org/t/p/w1280/a.jpg"]);
    // the ambient copy comes first (below), the hero copy on top
    expect(html.indexOf("hero-bd-soft")).toBeLessThan(html.indexOf("hero-bd-sharp"));
  });
  it("carries the end-state numbers as CSS variables, and has no links", () => {
    expect(html).toContain(`--bd-strength:${HERO_BACKDROP.strength}`);
    expect(html).toContain(`--bd-blur:${HERO_BACKDROP.blur}px`);
    expect(html).not.toContain("<a ");
  });
});
