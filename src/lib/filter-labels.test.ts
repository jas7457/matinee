import { describe, expect, it } from "vitest";
import { pickedLabel, scoresPillLabel } from "./filter-labels";

describe("pill labels", () => {
  it("genres: none / one / one plus the rest", () => {
    expect(pickedLabel([], "All genres")).toBe("All genres");
    expect(pickedLabel(["Comedy"], "All genres")).toBe("Comedy");
    expect(pickedLabel(["Comedy", "Horror", "Drama"], "All genres")).toBe("Comedy +2");
  });
  it("scores: plain text, no glyphs", () => {
    expect(scoresPillLabel({}, false)).toBe("Any score");
    expect(scoresPillLabel({ rt: "90" }, false)).toBe("Tomatometer 90+");
    expect(scoresPillLabel({ imdb: "7.5" }, false)).toBe("IMDb 7.5+");
    expect(scoresPillLabel({ rt: "90", pop: "80" }, false)).toBe("2 minimums");
    expect(scoresPillLabel({ rt: "0" }, false)).toBe("Any score");
    expect(scoresPillLabel({}, true)).toBe("Custom minimums");
    expect(scoresPillLabel({ pop: "80" }, true)).toBe("2 minimums");
  });
});
