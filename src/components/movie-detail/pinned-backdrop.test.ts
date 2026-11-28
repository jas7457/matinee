import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PinnedBackdrop } from "./pinned-backdrop";

describe("PinnedBackdrop (design lab)", () => {
  it("renders nothing without a backdrop (the page keeps today's look)", () => {
    expect(renderToStaticMarkup(createElement(PinnedBackdrop, { backdropPath: null, variant: "soft" }))).toBe("");
  });
  it("renders one aria-hidden fixed layer with the small w780 image and the variant's strength", () => {
    const soft = renderToStaticMarkup(createElement(PinnedBackdrop, { backdropPath: "/a.jpg", variant: "soft" }));
    expect(soft).toContain("https://image.tmdb.org/t/p/w780/a.jpg");
    expect(soft).toContain("--pin-strength:0.18");
    expect(soft).toContain('aria-hidden="true"');
    const strong = renderToStaticMarkup(createElement(PinnedBackdrop, { backdropPath: "/a.jpg", variant: "strong" }));
    expect(strong).toContain("--pin-strength:0.35");
    expect(strong).not.toContain("<a ");
  });

  describe("morph", () => {
    const html = renderToStaticMarkup(createElement(PinnedBackdrop, { backdropPath: "/a.jpg", variant: "morph" }));
    it("renders nothing without a backdrop", () => {
      expect(renderToStaticMarkup(createElement(PinnedBackdrop, { backdropPath: null, variant: "morph" }))).toBe("");
    });
    it("renders one aria-hidden fixed layer holding a sharp and a blurred copy of the SAME image (one download, same framing)", () => {
      expect(html).toContain('class="morph"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('class="morph-soft"');
      expect(html).toContain('class="morph-sharp"');
      const srcs = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
      expect(srcs).toEqual(["https://image.tmdb.org/t/p/w1280/a.jpg", "https://image.tmdb.org/t/p/w1280/a.jpg"]);
      // the ambient copy comes first (below), the hero copy on top
      expect(html.indexOf("morph-soft")).toBeLessThan(html.indexOf("morph-sharp"));
    });
    it("carries the end-state numbers (medium's) as CSS variables", () => {
      expect(html).toContain("--pin-strength:0.26");
      expect(html).toContain("--pin-blur:20px");
      expect(html).not.toContain("<a ");
    });
  });
});
