import { describe, expect, it } from "vitest";
import { dominantColor, NEUTRAL_POSTER_COLOR, safeColor } from "./poster-color";

/** Build RGBA pixels from [r,g,b,count] runs. */
function pixels(...runs: [number, number, number, number][]) {
  const out: number[] = [];
  for (const [r, g, b, n] of runs) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return Uint8Array.from(out);
}
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("dominantColor", () => {
  it("picks the colorful region over a big black background", () => {
    const c = dominantColor(pixels([5, 5, 8, 800], [200, 30, 40, 120]));
    expect(c).toMatch(/^#[0-9a-f]{6}$/);
    const h = hue(c);
    expect(h < 15 || h > 345).toBe(true); // red
  });
  it("picks the most prominent hue", () => {
    const c = dominantColor(pixels([30, 80, 220, 400], [220, 60, 40, 100], [240, 240, 240, 300]));
    expect(Math.abs(hue(c) - 220)).toBeLessThan(15); // blue wins
  });
  it("output is readable on dark backgrounds (never too dark or washed out)", () => {
    const dark = dominantColor(pixels([20, 0, 60, 500])); // very dark purple
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(dark.slice(i, i + 2), 16));
    expect(Math.max(r, g, b)).toBeGreaterThan(140);
  });
  it("greyscale or empty falls back to neutral", () => {
    expect(dominantColor(pixels([128, 128, 128, 200], [10, 10, 10, 200], [240, 240, 240, 200]))).toBe(NEUTRAL_POSTER_COLOR);
    expect(dominantColor(new Uint8Array(0))).toBe(NEUTRAL_POSTER_COLOR);
  });
  it("ignores transparent pixels", () => {
    expect(dominantColor(Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0]))).toBe(NEUTRAL_POSTER_COLOR);
  });
  it("safeColor only passes #rrggbb", () => {
    expect(safeColor("#aabbcc")).toBe("#aabbcc");
    expect(safeColor("red; background:url(x)")).toBeNull();
    expect(safeColor(null)).toBeNull();
  });
});
