import { describe, expect, it } from "vitest";
import { hexToHsl } from "./color";
import { withoutLabParams } from "./lab-params";
import { switchWhen } from "./when";
import { RIFF_VARIANTS, isRiff, usesPosterColors, AURORA_BLOBS, AURORA_FALLBACK, auroraKey, cardColor, parseHomeBg, pickAuroraColors, pickDaily, usableColor, wallPosters, washColor, type AuroraCard } from "./home-bg";

describe("parseHomeBg", () => {
  it("is off by default", () => {
    expect(parseHomeBg(undefined)).toBeNull();
    expect(parseHomeBg(null)).toBeNull();
    expect(parseHomeBg("")).toBeNull();
  });
  it("accepts exactly aurora, lobby, wall and the aurora riffs", () => {
    expect(parseHomeBg("aurora")).toBe("aurora");
    expect(parseHomeBg("lobby")).toBe("lobby");
    expect(parseHomeBg("wall")).toBe("wall");
    for (const v of ["aurora-soft", "aurora-spotlight", "aurora-edges", "aurora-band", "aurora-grain"]) {
      expect(parseHomeBg(v)).toBe(v);
      expect(isRiff(parseHomeBg(v))).toBe(true);
      expect(usesPosterColors(parseHomeBg(v))).toBe(true);
    }
    expect(RIFF_VARIANTS).toHaveLength(5);
  });
  it("only the aurora and its riffs read poster colours", () => {
    expect(usesPosterColors("aurora")).toBe(true);
    for (const v of ["lobby", "wall", null] as const) expect(usesPosterColors(v)).toBe(false);
    expect(isRiff("aurora")).toBe(false);
  });
  it("ignores everything else (case, whitespace, repeated params, junk, the other lab's values)", () => {
    for (const v of ["Aurora", " wall", "LOBBY", "aurora-", "aurora-gradient", "Aurora-Soft", "aurora-soft ", "on", "1", "true", "none", "aurora,wall", "soft", "strong"]) expect(parseHomeBg(v)).toBeNull();
    expect(parseHomeBg(["aurora", "wall"])).toBeNull();
  });
});

describe("the lab param never leaks", () => {
  it("withoutLabParams drops ?bg= and keeps the rest", () => {
    expect(withoutLabParams("/?bg=aurora")).toBe("/");
    expect(withoutLabParams("/theaters?bg=wall&when=soon")).toBe("/theaters?when=soon");
    expect(withoutLabParams("/?genres=27&bg=lobby&do=shelf.want#x")).toBe("/?genres=27&do=shelf.want#x");
    expect(withoutLabParams("/tv?bg=aurora&sort=popular")).toBe("/tv?sort=popular");
    expect(withoutLabParams("/?bg=aurora-spotlight&genres=27")).toBe("/?genres=27");
    expect(withoutLabParams("/theaters?when=soon&bg=aurora-band#x")).toBe("/theaters?when=soon#x");
    expect(withoutLabParams("https://matinee-topaz.vercel.app/?bg=wall")).toBe("https://matinee-topaz.vercel.app/");
  });
  it("leaves other URLs alone", () => {
    expect(withoutLabParams("/")).toBe("/");
    expect(withoutLabParams("/?when=soon")).toBe("/?when=soon");
    expect(withoutLabParams("/?background=1")).toBe("/?background=1");
  });
  it("the Now / Coming soon switch keeps the preview on the page (and nothing else is added)", () => {
    expect(switchWhen({ bg: "wall", genres: "27" }, "soon", "home")).toEqual({ bg: "wall", genres: "27", when: "soon" });
    expect(switchWhen({ bg: "wall" }, "now", "home")).toEqual({ bg: "wall" });
  });
});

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
    expect(auroraKey(pickAuroraColors(cards))).toBe(auroraKey(pickAuroraColors(cards)));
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

describe("pickDaily (lobby)", () => {
  const c = [{ tmdbId: 30 }, { tmdbId: 10 }, { tmdbId: 20 }, { tmdbId: 40 }, { tmdbId: 50 }];
  it("is empty-safe", () => expect(pickDaily([], "2026-11-30")).toBeNull());
  it("is the same all day, whatever order the shortlist arrives in", () => {
    const a = pickDaily(c, "2026-11-30", "home");
    expect(pickDaily([...c].reverse(), "2026-11-30", "home")).toEqual(a);
    expect(pickDaily(c, "2026-11-30", "home")).toEqual(a);
  });
  it("rotates through the shortlist over the days", () => {
    const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const picks = new Set(days.map((d) => pickDaily(c, d, "home")!.tmdbId));
    expect(picks.size).toBeGreaterThan(2);
    for (const p of picks) expect(c.map((x) => x.tmdbId)).toContain(p);
  });
  it("a one-title shortlist is always that title; scopes can differ", () => {
    expect(pickDaily([{ tmdbId: 7 }], "2026-12-01")).toEqual({ tmdbId: 7 });
    const scopes = ["home", "theaters", "tv"].map((s) => pickDaily(c, "2026-11-30", s)!.tmdbId);
    expect(scopes.every((x) => [10, 20, 30, 40, 50].includes(x))).toBe(true);
  });
});

describe("wallPosters", () => {
  it("takes the first posters that have artwork, distinct, up to the max", () => {
    const items = [
      { tmdbId: 1, posterPath: "/a.jpg" },
      { tmdbId: 2, posterPath: null },
      { tmdbId: 1, posterPath: "/a.jpg" },
      ...Array.from({ length: 30 }, (_, i) => ({ tmdbId: 100 + i, posterPath: `/p${i}.jpg` })),
    ];
    const w = wallPosters(items, 18);
    expect(w).toHaveLength(18);
    expect(w[0]).toEqual({ tmdbId: 1, posterPath: "/a.jpg" });
    expect(new Set(w.map((p) => p.tmdbId)).size).toBe(18);
    expect(w.some((p) => p.tmdbId === 2)).toBe(false);
  });
});
