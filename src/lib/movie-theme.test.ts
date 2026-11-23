import { describe, expect, it } from "vitest";
import { contrast, ensureContrast, hexToHsl, readableOn } from "./color";
import { buildMovieTheme, themeFailures } from "./movie-theme";
import { NEUTRAL_PALETTE } from "./poster-color";

describe("color helpers", () => {
  it("contrast: black/white is 21, same color is 1", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrast("#336699", "#336699")).toBeCloseTo(1, 5);
  });
  it("ensureContrast lightens on dark backgrounds and darkens on light ones", () => {
    const light = ensureContrast("#222244", ["#101020"], 4.5);
    expect(contrast(light, "#101020")).toBeGreaterThanOrEqual(4.5);
    expect(hexToHsl(light)[2]).toBeGreaterThan(hexToHsl("#222244")[2]);
    const dark = ensureContrast("#eeeeee", ["#ffffff"], 4.5);
    expect(contrast(dark, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
  it("readableOn picks text that passes on any background", () => {
    for (const bg of ["#ff4d7d", "#ffd54a", "#1d2b64", "#8f9bb3", "#ffffff", "#000000"]) {
      expect(contrast(readableOn(bg), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("buildMovieTheme: readability guard", () => {
  // Hostile palettes: near-black / near-white accents, neon yellow, pure blue, mismatched shadows.
  const palettes = [
    NEUTRAL_PALETTE,
    { dominant: "#e5801a", accent: "#ffe600", shadow: "#2a1a05" },
    { dominant: "#3650c9", accent: "#0a0a2a", shadow: "#0b1030" },
    { dominant: "#ffffff", accent: "#ffffff", shadow: "#ffffff" },
    { dominant: "#000000", accent: "#000000", shadow: "#000000" },
    { dominant: "#00ff00", accent: "#ff00ff", shadow: "#003300" },
    { dominant: "#0000ff", accent: "#0000aa", shadow: "#0000ff" },
    { dominant: "#cf4930", accent: "#e3791c", shadow: "#3a1008" },
  ];
  for (const p of palettes) {
    it(`passes AA for ${p.dominant}/${p.accent}/${p.shadow}`, () => {
      expect(themeFailures(buildMovieTheme(p))).toEqual([]);
    });
  }
  it("falls back to the neutral palette when there is none, and emits override variables", () => {
    const t = buildMovieTheme(null);
    expect(themeFailures(t)).toEqual([]);
    for (const k of ["--s1", "--s2", "--s3", "--accent", "--on-accent", "--heading", "--line-2"]) expect(t.vars[k]).toBeTruthy();
  });
  it("surfaces take the poster's hue", () => {
    const warm = buildMovieTheme({ dominant: "#e5801a", accent: "#ffa94d", shadow: "#2a1a05" });
    const [h] = hexToHsl(warm.solid.s1);
    expect(h).toBeGreaterThan(20);
    expect(h).toBeLessThan(50);
  });
});
