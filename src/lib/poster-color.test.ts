import { describe, expect, it } from "vitest";
import { contrast } from "./color";
import { decodePixels, dominantColor, NEUTRAL_PALETTE, NEUTRAL_POSTER_COLOR, posterPalette, safeColor, safePalette } from "./poster-color";
import { PNG } from "pngjs";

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

describe("posterPalette", () => {
  it("dominant matches dominantColor; accent is a different vivid hue when the poster has two", () => {
    const px = pixels([30, 80, 220, 400], [230, 140, 20, 220], [5, 5, 8, 300]);
    const p = posterPalette(px);
    expect(p.dominant).toBe(dominantColor(px));
    expect(Math.abs(hue(p.dominant) - 220)).toBeLessThan(15);
    expect(Math.abs(hue(p.accent) - 35)).toBeLessThan(20); // the orange
    expect(hue(p.shadow)).toBeCloseTo(hue(p.dominant), -1);
  });
  it("single-hue poster: accent is a brighter neighbour, shadow is deep", () => {
    const p = posterPalette(pixels([200, 30, 40, 300], [5, 5, 8, 300]));
    expect(p.accent).not.toBe(p.dominant);
    const lum = (h: string) => parseInt(h.slice(1, 3), 16) + parseInt(h.slice(3, 5), 16) + parseInt(h.slice(5, 7), 16);
    expect(lum(p.shadow)).toBeLessThan(150);
  });
  it("greyscale → neutral palette", () => {
    expect(posterPalette(pixels([128, 128, 128, 100]))).toEqual(NEUTRAL_PALETTE);
  });
  it("safePalette validates", () => {
    expect(safePalette({ dominant: "#aabbcc", accent: "#112233", shadow: "#000000" })).toEqual({ dominant: "#aabbcc", accent: "#112233", shadow: "#000000" });
    expect(safePalette({ dominant: "x", accent: "#112233", shadow: "#000000" })).toBeNull();
    expect(safePalette(null)).toBeNull();
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 0);
  });
});

describe("decodePixels", () => {
  it("decodes PNG logos (and rejects junk)", () => {
    const png = new PNG({ width: 2, height: 2 });
    for (let i = 0; i < 4; i++) png.data.set([200, 30, 40, 255], i * 4);
    const px = decodePixels(new Uint8Array(PNG.sync.write(png)));
    expect(dominantColor(px)).toMatch(/^#[0-9a-f]{6}$/);
    expect(Array.from(px).slice(0, 4)).toEqual([200, 30, 40, 255]);
    expect(() => decodePixels(new Uint8Array([1, 2, 3]))).toThrow();
  });
});
