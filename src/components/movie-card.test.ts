import { describe, expect, it } from "vitest";
import { audienceIsBucketed, fmtCompact, fmtCount } from "./movie-card";

describe("count formatting", () => {
  it("compact: exact under 1,000, then K / M", () => {
    expect(fmtCompact(6)).toBe("6");
    expect(fmtCompact(516)).toBe("516");
    expect(fmtCompact(2230)).toBe("2.2K");
    expect(fmtCompact(28132)).toBe("28K");
    expect(fmtCompact(607539)).toBe("607K");
    expect(fmtCompact(1250000)).toBe("1.2M");
    expect(fmtCompact(25000, true)).toBe("25K+");
    expect(fmtCompact(50, true)).toBe("50+");
  });
  it("audience counts of 50+ are buckets", () => {
    expect(audienceIsBucketed(26)).toBe(false);
    expect(audienceIsBucketed(50)).toBe(true);
    expect(fmtCount(25000, "rating", true)).toBe("25,000+ ratings");
    expect(fmtCount(1, "review")).toBe("1 review");
  });
});
