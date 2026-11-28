import { describe, expect, it } from "vitest";
import { BACKDROP_VARIANTS, parseBackdropVariant, withoutLabParams } from "./backdrop-lab";

describe("parseBackdropVariant", () => {
  it("is off by default", () => {
    expect(parseBackdropVariant(undefined)).toBeNull();
    expect(parseBackdropVariant(null)).toBeNull();
    expect(parseBackdropVariant("")).toBeNull();
  });
  it("accepts exactly soft, medium, strong and morph", () => {
    expect(parseBackdropVariant("soft")).toBe("soft");
    expect(parseBackdropVariant("medium")).toBe("medium");
    expect(parseBackdropVariant("strong")).toBe("strong");
    expect(parseBackdropVariant("morph")).toBe("morph");
  });
  it("ignores everything else (case, whitespace, repeated params, junk)", () => {
    for (const v of ["Soft", " soft", "STRONG", "Morph", "morph ", "morphs", "on", "1", "true", "none", "soft,strong"]) expect(parseBackdropVariant(v)).toBeNull();
    expect(parseBackdropVariant(["soft", "strong"])).toBeNull();
  });
  it("strong is stronger and lighter-blurred than soft", () => {
    expect(BACKDROP_VARIANTS.strong.strength).toBeGreaterThan(BACKDROP_VARIANTS.soft.strength);
    // medium sits in between on strength and blur
    expect(BACKDROP_VARIANTS.medium.strength).toBeGreaterThan(BACKDROP_VARIANTS.soft.strength);
    expect(BACKDROP_VARIANTS.medium.strength).toBeLessThan(BACKDROP_VARIANTS.strong.strength);
    expect(BACKDROP_VARIANTS.medium.blur).toBeLessThan(BACKDROP_VARIANTS.soft.blur);
    expect(BACKDROP_VARIANTS.medium.blur).toBeGreaterThan(BACKDROP_VARIANTS.strong.blur);
    expect(BACKDROP_VARIANTS.strong.blur).toBeLessThan(BACKDROP_VARIANTS.soft.blur);
    expect(BACKDROP_VARIANTS.soft.strength).toBeGreaterThanOrEqual(0.15);
    expect(BACKDROP_VARIANTS.strong.strength).toBeLessThanOrEqual(0.4);
  });
});

describe("morph", () => {
  it("ends where medium does (so the two can be compared)", () => {
    expect(BACKDROP_VARIANTS.morph).toEqual(BACKDROP_VARIANTS.medium);
  });
});

describe("withoutLabParams", () => {
  it("drops the lab param and keeps the rest", () => {
    expect(withoutLabParams("/movie/1?backdrop=soft")).toBe("/movie/1");
    expect(withoutLabParams("/movie/1?backdrop=morph")).toBe("/movie/1");
    expect(withoutLabParams("/tv/95396?season=2&backdrop=strong")).toBe("/tv/95396?season=2");
    expect(withoutLabParams("/tv/95396?backdrop=soft&do=shelf.want#seasons")).toBe("/tv/95396?do=shelf.want#seasons");
    expect(withoutLabParams("/movie/1?backdrop=soft#cast")).toBe("/movie/1#cast");
  });
  it("leaves other URLs alone", () => {
    expect(withoutLabParams("/movie/1")).toBe("/movie/1");
    expect(withoutLabParams("/tv/1?season=2#seasons")).toBe("/tv/1?season=2#seasons");
    expect(withoutLabParams("/?q=a%20b")).toBe("/?q=a%20b");
  });
});
