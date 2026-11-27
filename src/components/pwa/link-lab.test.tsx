import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkLab } from "./link-lab";

describe("LinkLab (server render)", () => {
  const html = renderToStaticMarkup(<LinkLab />);
  it("renders every test with the markup its method calls for", () => {
    expect(html).toContain('href="https://example.com/"');
    expect(html).toMatch(/<a href="https:\/\/example\.com\/" target="_blank"[^>]*>/);
    expect(html).toMatch(/<a href="https:\/\/example\.com\/" target="_blank" rel="noopener"[^>]*>/);
    expect(html).toContain('<form action="https://example.com/" method="get">');
    expect(html).toContain('href="/debug/pwa/go"');
    expect(html).toContain('href="x-safari-https://example.com/"');
    expect(html).toContain('href="https://www.themoviedb.org/"');
    expect(html).toContain('href="https://music-tier.vercel.app/"');
  });
  it("has the report tools and no data of the person", () => {
    expect(html).toContain("Copy report");
    expect(html).toContain("Unregister service worker");
    expect(html).not.toMatch(/token|password|cookie value/i);
  });
});
