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
});
