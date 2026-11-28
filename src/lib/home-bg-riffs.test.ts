import { describe, expect, it } from "vitest";
import { hexToHsl } from "./color";
import { RIFF_VARIANTS } from "./home-bg";
import { RIFF_FALLBACK, pickBand, pickEdgeColors, pickGrainColors, pickSoftColor, pickSpotlight, quiet, riffKey, riffVars, rowsOf, visibleRatio, type RiffCard, type Viewport } from "./home-bg-riffs";

const VP: Viewport = { w: 1200, h: 800, scrollY: 0 };
const W = 180;
const H = 270;
const card = (id: string, col: number, y: number, dominant: string | null, accent: string | null = null): RiffCard => ({ id, dominant, accent, x: 20 + col * 195, y, w: W, h: H });
const hue = (hex: string) => hexToHsl(hex)[0];
const gap = (a: string, b: string) => {
  const d = Math.abs(hue(a) - hue(b));
  return d > 180 ? 360 - d : d;
};
const RED = "#dd2222";
const GREEN = "#22cc55";
const BLUE = "#2244dd";
const YELLOW = "#ddcc22";
const lightness = (hex: string) => hexToHsl(hex)[2];

describe("visibleRatio / rowsOf", () => {
  it("is the visible share of the card", () => {
    expect(visibleRatio({ x: 0, y: 0, w: 100, h: 100 }, VP)).toBe(1);
    expect(visibleRatio({ x: 0, y: 700, w: 100, h: 200 }, VP)).toBeCloseTo(0.5);
    expect(visibleRatio({ x: 0, y: -50, w: 100, h: 100 }, VP)).toBeCloseTo(0.5);
    expect(visibleRatio({ x: 0, y: 900, w: 100, h: 100 }, VP)).toBe(0);
    expect(visibleRatio({ x: 0, y: 0, w: 0, h: 0 }, VP)).toBe(0);
  });
  it("groups cards into rows by their top edge", () => {
    const rows = rowsOf([card("c", 0, 400, RED), card("a", 0, 100, RED), card("b", 1, 103, RED), card("d", 1, 402, RED)]);
    expect(rows.map((r) => r.map((c) => c.id))).toEqual([["a", "b"], ["c", "d"]]);
  });
});

describe("aurora-soft: one barely-there wash from the top-most visible row", () => {
  it("takes the hue of the top row, not the rows below", () => {
    const c = pickSoftColor([card("a", 0, 100, RED), card("b", 1, 100, RED), card("c", 0, 400, BLUE), card("d", 1, 400, BLUE), card("e", 2, 400, BLUE)], VP);
    expect(gap(c, RED)).toBeLessThan(25);
  });
  it("ignores cards that are barely on screen, and follows the next row when the top one scrolls out", () => {
    const c = pickSoftColor([card("a", 0, -240, RED), card("b", 0, 100, BLUE)], VP);
    expect(gap(c, BLUE)).toBeLessThan(25);
  });
  it("a top row with no colour falls back to the rows below, then to the fallback", () => {
    expect(gap(pickSoftColor([card("a", 0, 100, "#101010"), card("b", 0, 400, GREEN)], VP), GREEN)).toBeLessThan(25);
    expect(pickSoftColor([card("a", 0, 100, "#101010")], VP)).toBe(RIFF_FALLBACK);
    expect(pickSoftColor([], VP)).toBe(RIFF_FALLBACK);
  });
  it("is dark and muted whatever the poster", () => {
    for (const c of [RED, GREEN, BLUE, YELLOW, "#ff00ff", "#00ffff"]) expect(lightness(pickSoftColor([card("a", 0, 100, c)], VP))).toBeLessThan(0.4);
  });
});

describe("aurora-spotlight: a glow behind one card", () => {
  const cards = [card("a", 0, 40, RED), card("b", 2, 265, GREEN), card("c", 4, 265, BLUE), card("d", 1, 600, YELLOW)];
  it("picks the fully visible card nearest the middle of the screen, and places the glow on it (page pixels)", () => {
    const s = pickSpotlight(cards, { ...VP, scrollY: 1000 })!;
    expect(gap(s.color, GREEN)).toBeLessThan(25);
    expect(s.x).toBe(20 + 2 * 195 + W / 2);
    expect(s.y).toBe(265 + H / 2 + 1000);
    expect(s.size).toBeGreaterThanOrEqual(440);
    expect(s.size).toBeLessThanOrEqual(1100);
  });
  it("skips cards that are cut off and cards without colour", () => {
    expect(pickSpotlight([card("a", 0, 700, RED), card("b", 1, 300, "#111111", "#eeeeee")], VP)).toBeNull();
    expect(gap(pickSpotlight([card("a", 0, 700, RED), card("b", 1, 100, BLUE)], VP)!.color, BLUE)).toBeLessThan(25);
  });
  it("the hovered card (desktop) leads, as long as it is mostly on screen", () => {
    const hov = card("d", 1, 600, YELLOW);
    expect(gap(pickSpotlight(cards, VP, hov)!.color, YELLOW)).toBeLessThan(25);
    expect(gap(pickSpotlight(cards, VP, card("z", 1, 790, YELLOW))!.color, YELLOW)).toBeGreaterThan(25); // 10px visible: ignored
    expect(gap(pickSpotlight(cards, VP, card("z", 1, 300, "#101010"))!.color, GREEN)).toBeLessThan(25); // hovered poster has no colour
  });
  it("is stable whatever order the cards come in", () => {
    expect(pickSpotlight([...cards].reverse(), VP)).toEqual(pickSpotlight(cards, VP));
  });
});

describe("aurora-edges: one colour per side", () => {
  it("each side takes the colour of the cards near it", () => {
    const e = pickEdgeColors([card("a", 0, 100, RED), card("b", 1, 100, RED), card("c", 4, 100, BLUE), card("d", 5, 100, BLUE)], VP);
    expect(gap(e.left, RED)).toBeLessThan(25);
    expect(gap(e.right, BLUE)).toBeLessThan(25);
  });
  it("the outer column outweighs several inner ones", () => {
    const e = pickEdgeColors([card("a", 0, 100, GREEN), card("b", 2, 100, RED), card("c", 3, 100, RED)], VP);
    expect(gap(e.left, GREEN)).toBeLessThan(25);
  });
  it("a side without colour borrows the other side's; none at all falls back", () => {
    const e = pickEdgeColors([card("a", 0, 100, "#101010"), card("b", 5, 100, BLUE)], VP);
    expect(gap(e.left, BLUE)).toBeLessThan(25);
    expect(pickEdgeColors([], VP)).toEqual({ left: RIFF_FALLBACK, right: RIFF_FALLBACK });
  });
  it("is dark and muted", () => {
    const e = pickEdgeColors([card("a", 0, 100, "#ff0000"), card("b", 5, 100, "#00ffff")], VP);
    expect(lightness(e.left)).toBeLessThan(0.4);
    expect(lightness(e.right)).toBeLessThan(0.4);
  });
});

describe("aurora-band: a band behind the row at the middle of the screen", () => {
  const rows = [card("a", 0, 20, RED), card("b", 1, 20, RED), card("c", 0, 330, GREEN), card("d", 1, 330, BLUE), card("e", 2, 330, YELLOW), card("f", 0, 640, RED)];
  it("picks the row nearest the middle and places the band on it (page pixels, feathered)", () => {
    const b = pickBand(rows, { ...VP, scrollY: 500 })!;
    expect(b.top).toBe(330 + 500 - Math.round(H * 0.5));
    expect(b.height).toBe(H + Math.round(H * 0.5) * 2);
    expect(b.gradient.startsWith("linear-gradient(90deg, #")).toBe(true);
  });
  it("runs through the row's own colours, left to right, one stop per poster", () => {
    const b = pickBand(rows, VP)!;
    const stops = [...b.gradient.matchAll(/(#[0-9a-f]{6}) ([\d.]+)%/g)];
    expect(stops).toHaveLength(3);
    expect(gap(stops[0][1], GREEN)).toBeLessThan(25);
    expect(gap(stops[1][1], BLUE)).toBeLessThan(25);
    expect(gap(stops[2][1], YELLOW)).toBeLessThan(25);
    const at = stops.map((s) => Number(s[2]));
    expect(at).toEqual([...at].sort((x, y) => x - y));
  });
  it("one coloured poster gives a flat band; none gives the fallback; no cards give nothing", () => {
    expect(pickBand([card("a", 0, 300, RED), card("b", 1, 300, "#111111")], VP)!.gradient).toMatch(/^linear-gradient\(90deg, (#[0-9a-f]{6}), \1\)$/);
    expect(pickBand([card("a", 0, 300, "#111111")], VP)!.gradient).toContain(RIFF_FALLBACK);
    expect(pickBand([], VP)).toBeNull();
    expect(pickBand([card("a", 0, 1500, RED)], VP)).toBeNull();
  });
  it("is stable whatever order the cards come in", () => {
    expect(pickBand([...rows].reverse(), VP)).toEqual(pickBand(rows, VP));
  });
});

describe("aurora-grain: the aurora, less saturated", () => {
  const cards = [card("a", 0, 100, "#ee1111"), card("b", 1, 100, "#11cc44"), card("c", 2, 100, "#1133ee")];
  it("returns three colours that keep the posters' hues but are quieter than the aurora's", () => {
    const g = pickGrainColors(cards, VP);
    expect(g).toHaveLength(3);
    expect(gap(g[0], "#ee1111")).toBeLessThan(30);
    for (const c of g) expect(hexToHsl(c)[1]).toBeLessThan(0.45);
  });
  it("a hovered poster leads", () => {
    expect(gap(pickGrainColors(cards, VP, card("z", 5, 100, "#ddcc22"))[0], "#ddcc22")).toBeLessThan(30);
  });
  it("quiet() lowers saturation and stays dark", () => {
    expect(hexToHsl(quiet("#ff0000"))[1]).toBeLessThan(hexToHsl("#ff0000")[1]);
    expect(quiet("#ff0000", 0.6, 0.12)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("riffVars / riffKey", () => {
  const cards = [card("a", 0, 100, RED), card("b", 1, 100, BLUE), card("c", 2, 400, GREEN)];
  it("every variant gives its own custom properties", () => {
    const keys = Object.fromEntries(RIFF_VARIANTS.map((v) => [v, Object.keys(riffVars(v, cards, VP)!).sort()]));
    expect(keys).toEqual({
      "aurora-soft": ["--c1"],
      "aurora-spotlight": ["--g", "--ss", "--sx", "--sy"],
      "aurora-edges": ["--l", "--r"],
      "aurora-band": ["--band", "--bh", "--by"],
      "aurora-grain": ["--c1", "--c2", "--c3"],
    });
  });
  it("only hex colours, px lengths and our own gradient ever reach the CSS", () => {
    for (const v of RIFF_VARIANTS) for (const x of Object.values(riffVars(v, cards, VP)!)) expect(x).toMatch(/^(#[0-9a-f]{6}|-?\d+px|linear-gradient\(90deg(, #[0-9a-f]{6}( [\d.]+%)?)+\))$/);
  });
  it("spotlight and band have nothing to show with no cards; the colour-only ones always show something", () => {
    expect(riffVars("aurora-spotlight", [], VP)).toBeNull();
    expect(riffVars("aurora-band", [], VP)).toBeNull();
    for (const v of ["aurora-soft", "aurora-edges", "aurora-grain"] as const) expect(riffVars(v, [], VP)).not.toBeNull();
    expect(riffKey(null)).toBe("");
  });
  it("the key changes with the colours and with the position", () => {
    expect(riffKey(riffVars("aurora-soft", cards, VP))).toBe(riffKey(riffVars("aurora-soft", [...cards].reverse(), VP)));
    expect(riffKey(riffVars("aurora-soft", cards, VP))).not.toBe(riffKey(riffVars("aurora-soft", [card("a", 0, 100, GREEN)], VP)));
    expect(riffKey(riffVars("aurora-band", cards, VP))).not.toBe(riffKey(riffVars("aurora-band", cards, { ...VP, scrollY: 300 })));
  });
});
