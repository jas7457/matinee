import { describe, expect, it } from "vitest";
import { isStuck } from "./sticky-state";

describe("isStuck", () => {
  it("is not stuck while the sentinel is in view (the bar is in its normal place)", () => {
    expect(isStuck({ isIntersecting: true, top: 300, rootTop: 0 })).toBe(false);
    expect(isStuck({ isIntersecting: true, top: 0, rootTop: 0 })).toBe(false);
  });
  it("is stuck once the sentinel has scrolled out through the top", () => {
    expect(isStuck({ isIntersecting: false, top: -40, rootTop: 0 })).toBe(true);
    // Installed app: the observed area starts below the safe-area inset.
    expect(isStuck({ isIntersecting: false, top: 20, rootTop: 47 })).toBe(true);
  });
  it("is not stuck when the sentinel is below the fold (the bar is further down the page)", () => {
    expect(isStuck({ isIntersecting: false, top: 1200, rootTop: 0 })).toBe(false);
  });
});
