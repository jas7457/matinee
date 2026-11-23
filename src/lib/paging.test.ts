import { describe, expect, it } from "vitest";
import { AUTO_PAGES, loadsOnScroll } from "./paging";

describe("endless scroll, then Load more", () => {
  it("scrolling loads the first 3 pages by itself", () => {
    expect(AUTO_PAGES).toBe(3);
    expect([0, 1, 2].map(loadsOnScroll)).toEqual([true, true, true]);
  });
  it("after that the next page waits for a click", () => {
    expect(loadsOnScroll(3)).toBe(false);
    expect(loadsOnScroll(10)).toBe(false);
  });
});
