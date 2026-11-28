import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildMovieTheme } from "@/lib/movie-theme";
import { DetailLayout } from "./layout";

const render = (pinned: "morph" | "soft" | null, backdropPath: string | null) =>
  renderToStaticMarkup(
    createElement(DetailLayout, {
      theme: buildMovieTheme(null),
      title: "T",
      tagline: null,
      posterPath: null,
      backdropPath,
      posterColor: null,
      metaLine: null,
      status: null,
      actions: null,
      whereCompact: null,
      main: null,
      side: null,
      pinned,
    }),
  );
// <img> tags only (React may also hoist a <link rel="preload"> for an image).
const count = (html: string, s: string) => (html.match(/<img [^>]*>/g) ?? []).filter((t) => t.includes(s)).length;

describe("DetailLayout backdrop (design lab)", () => {
  it("off by default: one hero image, no fixed layers", () => {
    const html = render(null, "/a.jpg");
    expect(count(html, "t/p/w1280/a.jpg")).toBe(1);
    expect(html).not.toContain('class="morph');
    expect(html).not.toContain('class="pin"');
  });
  it("morph: the hero's own image moves into the fixed layer (not drawn twice by the hero)", () => {
    const html = render("morph", "/a.jpg");
    // two copies, both inside the fixed morph layer
    expect(count(html, "t/p/w1280/a.jpg")).toBe(2);
    const layer = html.slice(html.indexOf('class="morph"'));
    expect(count(layer.slice(0, layer.indexOf("</article>")), "t/p/w1280/a.jpg")).toBe(2);
    expect(html.indexOf('class="morph"')).toBeLessThan(html.indexOf("data-stage"));
  });
  it("morph without a backdrop: today's look (fallback gradient, no layer)", () => {
    const html = render("morph", null);
    expect(html).not.toContain('class="morph');
    expect(html).toContain("linear-gradient(135deg");
  });
});
