import { describe, expect, it } from "vitest";
import { factSpans, factSpans2, metaItems } from "./detail-layout";

describe("factSpans (6-column track)", () => {
  it("never leaves a row with an empty hole", () => {
    // Every row of spans must add up to 6.
    for (let n = 1; n <= 12; n++) {
      const spans = factSpans(n);
      expect(spans).toHaveLength(n);
      let row = 0;
      for (const s of spans) {
        row += s;
        if (row === 6) row = 0;
        expect(row).toBeLessThan(6);
      }
      expect(row).toBe(0);
    }
  });
  it("4 facts are 2 + 2, 5 are 3 + 2, 1 fills the row", () => {
    expect(factSpans(4)).toEqual([3, 3, 3, 3]);
    expect(factSpans(5)).toEqual([2, 2, 2, 3, 3]);
    expect(factSpans(6)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(factSpans(1)).toEqual([6]);
    expect(factSpans(0)).toEqual([]);
  });
  it("on a phone an odd last fact spans both columns", () => {
    expect(factSpans2(5)).toEqual([1, 1, 1, 1, 2]);
    expect(factSpans2(4)).toEqual([1, 1, 1, 1]);
  });
});

describe("metaItems", () => {
  it("year · runtime · genres, genres as one item", () => {
    expect(metaItems({ year: "2026", runtime: "2h 53m", genres: ["Action", "Adventure", "Fantasy"] })).toEqual(["2026", "2h 53m", "Action, Adventure, Fantasy"]);
  });
  it("drops what is missing, so there is never a stray separator", () => {
    expect(metaItems({ year: "2026", runtime: null, genres: [] })).toEqual(["2026"]);
    expect(metaItems({ year: null, runtime: "1h 20m", genres: ["Horror"] })).toEqual(["1h 20m", "Horror"]);
    expect(metaItems({})).toEqual([]);
  });
});
