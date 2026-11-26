import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/site-header", () => ({ SiteHeader: () => null }));
vi.mock("@/components/site-footer", () => ({ SiteFooter: () => null }));

import NotFound from "./not-found";

describe("the 404 page", () => {
  it("is neutral about movies and shows, and offers both ways back", () => {
    const html = renderToStaticMarkup(createElement(NotFound));
    expect(html).toContain("Cut.");
    expect(html).toContain("That title isn’t in our reel");
    expect(html).not.toMatch(/That movie/);
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/tv"');
  });
});
