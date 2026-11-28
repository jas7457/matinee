import { describe, expect, it } from "vitest";
import { hexToHsl } from "./color";
import { AURORA_BLOBS, AURORA_FALLBACK, cardColor, glowKey, glowVars, pickAuroraColors, pickGlowColors, quiet, usableColor, visibleRatio, washColor, type AuroraCard, type GlowCard, type Viewport } from "./poster-glow";

const card = (id: string, ratio: number, dominant: string | null, accent: string | null = null): AuroraCard => ({ id, ratio, dominant, accent });
const hue = (hex: string) => hexToHsl(hex)[0];
/** Distance between two colours' hues, 0–180 (red sits on both sides of 0). */
const gap = (a: string, b: string) => {
  const d = Math.abs(hue(a) - hue(b));
  return d > 180 ? 360 - d : d;
};

describe("usableColor / cardColor", () => {
  it("rejects black, white, grey and junk", () => {
    for (const c of ["#000000", "#ffffff", "#808080", "#0b0b10", "nope", "", null, undefined]) expect(usableColor(c)).toBe(false);
    expect(usableColor("#c0392b")).toBe(true);
  });
  it("prefers the vivid accent, falls back to the dominant, else nothing", () => {
    expect(cardColor({ dominant: "#2255aa", accent: "#ff3366" })).toBe("#ff3366");
    expect(cardColor({ dominant: "#2255aa", accent: "#888888" })).toBe("#2255aa");
    expect(cardColor({ dominant: "#111111", accent: "#eeeeee" })).toBeNull();
  });
});

describe("washColor", () => {
  it("is always dark and muted, however loud the poster", () => {
    for (const c of ["#ff0000", "#00ff00", "#ffff00", "#ff00ff", "#00ffff", "#3fe0c5"]) {
      const [, s, l] = hexToHsl(washColor(c));
      expect(l).toBeLessThan(0.45);
      expect(s).toBeLessThan(0.66);
    }
  });
  it("keeps the hue", () => {
    expect(gap(washColor("#ff3030"), "#ff3030")).toBeLessThan(25);
  });
});

describe("pickAuroraColors", () => {
  it("always returns three washed colours, falling back to the site's own when no poster has colour", () => {
    expect(pickAuroraColors([])).toEqual(AURORA_FALLBACK);
    expect(pickAuroraColors([card("a", 1, "#111111")])).toEqual(AURORA_FALLBACK);
    expect(pickAuroraColors([card("a", 1, "#c0392b")])).toHaveLength(AURORA_BLOBS);
  });
  it("ignores cards that are barely on screen", () => {
    const seen = pickAuroraColors([card("a", 0.1, "#2255dd"), card("b", 1, "#dd2222")]);
    expect(seen.every((c) => gap(c, "#dd2222") < 25)).toBe(true);
  });
  it("the most visible hue leads, and similar hues pool their votes", () => {
    const out = pickAuroraColors([card("a", 0.5, "#dd2222"), card("b", 0.5, "#dd3322"), card("c", 0.6, "#2244dd")]);
    // red (0.5 + 0.5 = 1.0) beats the single blue (0.6)
    expect(gap(out[0], "#dd2222")).toBeLessThan(25);
    expect(gap(out[1], "#2244dd")).toBeLessThan(25);
  });
  it("is stable: same cards in any order give the same colours", () => {
    const cards = [card("a", 1, "#dd2222"), card("b", 0.8, "#22dd55"), card("c", 0.6, "#2244dd"), card("d", 0.4, "#ddcc22")];
    expect(pickAuroraColors(cards)).toEqual(pickAuroraColors([...cards].reverse()));
  });
  it("a hovered poster leads the wash (desktop nudge)", () => {
    const cards = [card("a", 1, "#dd2222"), card("b", 0.8, "#22dd55")];
    const out = pickAuroraColors(cards, { hovered: { dominant: "#2244dd", accent: null } });
    expect(gap(out[0], "#2244dd")).toBeLessThan(25);
    // a hovered colour with no hue (black poster) changes nothing
    expect(pickAuroraColors(cards, { hovered: { dominant: "#101010", accent: null } })).toEqual(pickAuroraColors(cards));
  });
  it("prefers the accent over the dominant", () => {
    const out = pickAuroraColors([card("a", 1, "#223355", "#ee3344")]);
    expect(gap(out[0], "#ee3344")).toBeLessThan(25);
  });
});

const VP: Viewport = { w: 1200, h: 800 };
const gcard = (id: string, col: number, y: number, dominant: string | null, accent: string | null = null): GlowCard => ({ id, dominant, accent, x: 20 + col * 195, y, w: 180, h: 270 });

describe("visibleRatio", () => {
  it("is the visible share of the card", () => {
    expect(visibleRatio({ x: 0, y: 0, w: 100, h: 100 }, VP)).toBe(1);
    expect(visibleRatio({ x: 0, y: 700, w: 100, h: 200 }, VP)).toBeCloseTo(0.5);
    expect(visibleRatio({ x: 0, y: -50, w: 100, h: 100 }, VP)).toBeCloseTo(0.5);
    expect(visibleRatio({ x: 0, y: 900, w: 100, h: 100 }, VP)).toBe(0);
    expect(visibleRatio({ x: 0, y: 0, w: 0, h: 0 }, VP)).toBe(0);
  });
});

describe("the glow's colours: the aurora, less saturated", () => {
  const cards = [gcard("a", 0, 100, "#ee1111"), gcard("b", 1, 100, "#11cc44"), gcard("c", 2, 100, "#1133ee")];
  it("returns three colours that keep the posters' hues but are quieter than the aurora's", () => {
    const g = pickGlowColors(cards, VP);
    expect(g).toHaveLength(3);
    expect(gap(g[0], "#ee1111")).toBeLessThan(30);
    for (const c of g) expect(hexToHsl(c)[1]).toBeLessThan(0.45);
  });
  it("a hovered poster leads", () => {
    expect(gap(pickGlowColors(cards, VP, gcard("z", 5, 100, "#ddcc22"))[0], "#ddcc22")).toBeLessThan(30);
  });
  it("ignores cards that are barely on screen, and works with nothing on screen (the site's own colours)", () => {
    const g = pickGlowColors([gcard("a", 0, 760, "#ee1111"), gcard("b", 1, 100, "#1133ee")], VP);
    for (const c of g) expect(gap(c, "#1133ee")).toBeLessThan(30);
    expect(pickGlowColors([], VP)).toHaveLength(3);
  });
  it("quiet() lowers saturation and stays dark", () => {
    expect(hexToHsl(quiet("#ff0000"))[1]).toBeLessThan(hexToHsl("#ff0000")[1]);
    expect(quiet("#ff0000", 0.6, 0.12)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("glowVars / glowKey", () => {
  const cards = [gcard("a", 0, 100, "#dd2222"), gcard("b", 1, 100, "#2244dd"), gcard("c", 2, 400, "#22cc55")];
  it("gives exactly the three colour properties, only hex colours (nothing else reaches the CSS)", () => {
    const v = glowVars(cards, VP);
    expect(Object.keys(v).sort()).toEqual(["--c1", "--c2", "--c3"]);
    for (const x of Object.values(v)) expect(x).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("the key ignores card order and changes with the colours", () => {
    expect(glowKey(glowVars(cards, VP))).toBe(glowKey(glowVars([...cards].reverse(), VP)));
    expect(glowKey(glowVars(cards, VP))).not.toBe(glowKey(glowVars([gcard("a", 0, 100, "#22cc55")], VP)));
  });
});
