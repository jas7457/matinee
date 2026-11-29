import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildMovieTheme } from "@/lib/movie-theme";
import { DetailLayout } from "./layout";

const render = (backdropPath: string | null, posterPath: string | null = null) =>
  renderToStaticMarkup(
    createElement(DetailLayout, {
      theme: buildMovieTheme(null),
      title: "T",
      tagline: null,
      posterPath,
      backdropPath,
      posterColor: null,
      metaLine: null,
      status: null,
      actions: null,
      whereCompact: null,
      main: null,
      side: null,
    }),
  );
// <img> tags only (React may also hoist a <link rel="preload"> for an image).
const count = (html: string, s: string) => (html.match(/<img [^>]*>/g) ?? []).filter((t) => t.includes(s)).length;

describe("DetailLayout hero backdrop", () => {
  it("with a backdrop, the hero image lives in the fixed layer (always on, no param): three copies, all inside it, before the stage", () => {
    const html = render("/a.jpg");
    expect(count(html, "t/p/w1280/a.jpg")).toBe(3);
    const layer = html.slice(html.indexOf('class="hero-bd"'));
    expect(count(layer.slice(0, layer.indexOf("</article>")), "t/p/w1280/a.jpg")).toBe(3);
    expect(html.indexOf('class="hero-bd"')).toBeLessThan(html.indexOf("data-stage"));
    // the hero itself no longer draws the artwork
    expect(html).not.toContain("linear-gradient(135deg");
  });
  it("the poster wash follows the artwork: fixed (inside HeroBackdrop) with a backdrop, in the page flow without one, never both", () => {
    const withBd = render("/a.jpg", "/p.jpg");
    expect(withBd.match(/blur\(64px\)/g)).toHaveLength(1); // the wash image (the poster box has its own copies)
    expect(withBd).toContain("hero-wash");
    expect(withBd).not.toContain("absolute inset-x-0 top-0 h-[min(1700px,100%)]");
    expect(withBd.indexOf("hero-wash")).toBeLessThan(withBd.indexOf('class="hero-bd"'));
    const noBd = render(null, "/p.jpg");
    expect(noBd.match(/blur\(64px\)/g)).toHaveLength(1);
    expect(noBd).not.toContain("hero-wash");
    expect(noBd).toContain("absolute inset-x-0 top-0 h-[min(1700px,100%)]");
  });
  it("without a backdrop: today's gradient hero, no fixed layer", () => {
    const html = render(null);
    expect(html).not.toContain("hero-bd");
    expect(count(html, "w1280")).toBe(0);
    expect(html).toContain("linear-gradient(135deg");
  });
});
