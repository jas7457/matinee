import { describe, expect, it } from "vitest";
import { contrast, readableOn } from "./color";
import { BRAND_COLORS, brandColorFor, SERVICES } from "./services";

describe("brand colors", () => {
  it("hand-picked colors win over the stored (logo-derived) one", () => {
    expect(brandColorFor("netflix", "#123456")).toBe(BRAND_COLORS.netflix);
    expect(brandColorFor("tubi", "#123456")).toBe("#123456");
    expect(brandColorFor("tubi", null)).toBeNull();
  });
  it("every featured service has a hand-picked color, and each reads against the dark page and its check mark", () => {
    for (const s of SERVICES.filter((x) => x.featured)) {
      const c = BRAND_COLORS[s.key];
      expect(c, s.key).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrast(c, "#090d20"), s.key).toBeGreaterThan(3);
      expect(contrast(readableOn(c, 3), c), s.key).toBeGreaterThanOrEqual(3);
    }
  });
});
