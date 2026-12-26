import { describe, expect, it } from "vitest";
import { sideColumnFits } from "./side-column";

describe("sideColumnFits", () => {
  // Header 72px: a column fits when height + 72 + 24 + 24 <= viewport height.
  it("a typical column (Odyssey 694, The Matrix 838) fits a 900px / 1000px viewport", () => {
    expect(sideColumnFits({ height: 694, headerBottom: 72, viewportHeight: 900 })).toBe(true);
    expect(sideColumnFits({ height: 838, headerBottom: 72, viewportHeight: 1000 })).toBe(true);
  });
  it("a column that would be cut off while stuck does not fit", () => {
    expect(sideColumnFits({ height: 838, headerBottom: 72, viewportHeight: 900 })).toBe(false);
    expect(sideColumnFits({ height: 1270, headerBottom: 72, viewportHeight: 1000 })).toBe(false);
  });
  it("is exact at the boundary and follows the header's size (iOS safe area)", () => {
    expect(sideColumnFits({ height: 780, headerBottom: 72, viewportHeight: 900 })).toBe(true);
    expect(sideColumnFits({ height: 781, headerBottom: 72, viewportHeight: 900 })).toBe(false);
    expect(sideColumnFits({ height: 780, headerBottom: 100, viewportHeight: 900 })).toBe(false);
  });
});
