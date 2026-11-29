import { describe, expect, it } from "vitest";
import { fallbackFor, showsBack } from "./back-nav";

describe("installed-app Back", () => {
  it("not on the tab roots; on every other page", () => {
    for (const p of ["/", "/theaters", "/tv", "/library", "/search", "/tv/"]) expect(showsBack(p), p).toBe(false);
    for (const p of ["/movie/1", "/tv/95396", "/person/2", "/u/matinee", "/l/abc", "/settings", "/notifications", "/friends", "/credits"]) expect(showsBack(p), p).toBe(true);
  });
  it("with no in-app history it goes to the page's parent", () => {
    expect(fallbackFor("/movie/1")).toBe("/");
    expect(fallbackFor("/tv/95396")).toBe("/tv");
    expect(fallbackFor("/l/abc")).toBe("/library#lists");
    expect(fallbackFor("/settings")).toBe("/library");
    expect(fallbackFor("/library/not-interested")).toBe("/library");
    expect(fallbackFor("/person/5")).toBe("/");
  });
});
