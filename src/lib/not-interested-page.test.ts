import { describe, expect, it } from "vitest";
import { askedPage, lastPageOf, NOT_INTERESTED_PAGE as P, pagerLabel, rowsOnPage } from "./not-interested-page";

describe("Library → Not interested paging", () => {
  it("?page= is a whole number >= 1, else page 1", () => {
    expect(askedPage(undefined)).toBe(1);
    expect(askedPage(["3", "4"])).toBe(3);
    for (const bad of ["0", "-2", "1.5", "x", ""]) expect(askedPage(bad)).toBe(1);
    expect(askedPage("500")).toBe(500); // past the end is the page's redirect, not this
  });
  it("the last page", () => {
    expect(lastPageOf(0)).toBe(1);
    expect(lastPageOf(P)).toBe(1);
    expect(lastPageOf(P + 1)).toBe(2);
    expect(lastPageOf(112)).toBe(4);
  });
  it("rows on a page, clamped (never negative)", () => {
    expect(rowsOnPage(1, 112)).toBe(30);
    expect(rowsOnPage(4, 112)).toBe(22);
    expect(rowsOnPage(9, 112)).toBe(0);
  });
  it("the range label is from the clamped page: never '61–60 of 12'", () => {
    expect(pagerLabel(1, 112)).toEqual({ count: 112, range: "1–30 of 112" });
    expect(pagerLabel(4, 112)).toEqual({ count: 112, range: "91–112 of 112" });
    expect(pagerLabel(3, 12)).toEqual({ count: 12, range: "1–12 of 12" }); // page 3 of a 12-title list reads as page 1
    expect(pagerLabel(1, 0)).toEqual({ count: 0, range: null });
  });
  it("Undo updates the count and the range", () => {
    expect(pagerLabel(2, 40, 1)).toEqual({ count: 39, range: "31–39 of 39" });
    expect(pagerLabel(1, 40, 3)).toEqual({ count: 37, range: "1–27 of 37" });
    expect(pagerLabel(1, 2, 2)).toEqual({ count: 0, range: null });
  });
});
