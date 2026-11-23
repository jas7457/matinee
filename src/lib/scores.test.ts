import { describe, expect, it } from "vitest";
import { scoreCountLabel } from "@/components/scores";

describe("hero score counts", () => {
  it("count + noun under each score", () => {
    expect(scoreCountLabel({ key: "tomatometer", sub: "516" })).toBe("516 reviews");
    expect(scoreCountLabel({ key: "popcornmeter", sub: "25K+" })).toBe("25K+ ratings");
    expect(scoreCountLabel({ key: "imdb", sub: "585K" })).toBe("585K votes");
    expect(scoreCountLabel({ key: "tomatometer", sub: "1" })).toBe("1 review");
    expect(scoreCountLabel({ key: "imdb", sub: null })).toBeNull();
  });
});
