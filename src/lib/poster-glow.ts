/**
 * The browse pages' background (At Home, In Theaters, TV): a soft glow that takes its colours from the posters on screen, under a fine
 * film grain and a vignette. Always on, not a setting, no URL parameter. Pure colour logic here (unit tested); the layer that applies it
 * is src/components/poster-glow.tsx and the `.poster-glow*` CSS in globals.css.
 *
 * The cards on screen vote (weight = visible share, read once after scrolling settles, never per frame); the picks go through
 * `washColor` / `quiet`, i.e. they are mixed toward the Midnight navy, so text on top stays legible however loud a poster is.
 */
import { hexToHsl, hslToHex, hexToRgb } from "./color";

/** The Midnight navy the washes are mixed toward (`--bg`). */
export const NAVY = "#090d20";

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** `a` mixed toward `b` by `t` (0 = a, 1 = b), in sRGB. */
export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

/** A poster colour is worth showing when it has some colour and isn't near black or near white. */
export function usableColor(hex: string | null | undefined): boolean {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const [, s, l] = hexToHsl(hex);
  return s >= 0.22 && l >= 0.14 && l <= 0.86;
}

/**
 * A poster colour made safe for a background: saturation capped, lightness kept in a mid-dark band, then mixed toward the navy so
 * text on top of the wash stays legible however loud the poster is. Never flashy.
 */
export function washColor(hex: string, mix = 0.48): string {
  const [h, s, l] = hexToHsl(hex);
  const soft = hslToHex(h, Math.min(0.55, s * 0.8), Math.min(0.46, Math.max(0.3, l)));
  return mixHex(soft, NAVY, mix);
}

export type AuroraCard = {
  id: string;
  /** How much of the card is on screen, 0–1. */
  ratio: number;
  dominant?: string | null;
  accent?: string | null;
};

/** The vivid colour of a card when it has one (accent), else its dominant; null when the poster is only black / white / grey. */
export function cardColor(c: Pick<AuroraCard, "dominant" | "accent">): string | null {
  if (usableColor(c.accent)) return c.accent!;
  if (usableColor(c.dominant)) return c.dominant!;
  return null;
}

/** Shortest distance between two hues, 0–180 degrees. */
function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** What the wash shows when no poster gives a colour (the site's own glows, washed). */
export const AURORA_FALLBACK = ["#ff4d7d", "#3fe0c5", "#6a7bff"].map((c) => washColor(c, 0.58));

export const AURORA_BLOBS = 3;
/** A card must be at least this visible to count (the grid's partly scrolled-out rows don't pull the colour). */
export const AURORA_MIN_RATIO = 0.35;

/**
 * The 3 wash colours for the posters on screen. The most visible cards vote (weight = visible share); colours that are close in hue
 * pool their votes so the wash isn't three shades of one colour; the strongest hues win. `hovered` (desktop) leads the wash.
 * Always returns exactly AURORA_BLOBS washed colours (repeating when the posters give fewer hues, falling back to the site's
 * own pink / teal / blue when they give none).
 */
export function pickAuroraColors(cards: AuroraCard[], opts: { hovered?: Pick<AuroraCard, "dominant" | "accent"> | null } = {}): string[] {
  const seen = cards
    .filter((c) => c.ratio >= AURORA_MIN_RATIO)
    .sort((a, b) => b.ratio - a.ratio || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 12);
  type Cluster = { hex: string; hue: number; weight: number };
  const clusters: Cluster[] = [];
  for (const c of seen) {
    const hex = cardColor(c);
    if (!hex) continue;
    const [hue] = hexToHsl(hex);
    const near = clusters.find((k) => hueGap(k.hue, hue) < 32);
    if (near) near.weight += c.ratio;
    else clusters.push({ hex, hue, weight: c.ratio });
  }
  clusters.sort((a, b) => b.weight - a.weight);
  let picked = clusters.slice(0, AURORA_BLOBS).map((k) => k.hex);
  const hov = opts.hovered ? cardColor(opts.hovered) : null;
  if (hov) {
    // The hovered poster leads; drop whichever picked colour is closest to it (or the weakest) so there is no near-duplicate.
    const [hh] = hexToHsl(hov);
    const rest = picked.filter((p) => hueGap(hexToHsl(p)[0], hh) >= 32);
    picked = [hov, ...rest].slice(0, AURORA_BLOBS);
  }
  const out: string[] = [];
  for (let i = 0; i < AURORA_BLOBS; i++) out.push(picked.length ? washColor(picked[i % picked.length]) : AURORA_FALLBACK[i]);
  return out;
}

export type Viewport = { w: number; h: number };
/** A poster card on screen: its colours and its rectangle in viewport pixels. */
export type GlowCard = { id: string; dominant?: string | null; accent?: string | null; x: number; y: number; w: number; h: number };

/** How much of the card is inside the viewport, 0–1. */
export function visibleRatio(c: Pick<GlowCard, "x" | "y" | "w" | "h">, vp: Viewport): number {
  if (c.w <= 0 || c.h <= 0) return 0;
  const w = Math.min(c.x + c.w, vp.w) - Math.max(c.x, 0);
  const h = Math.min(c.y + c.h, vp.h) - Math.max(c.y, 0);
  return w <= 0 || h <= 0 ? 0 : (w * h) / (c.w * c.h);
}

/** `hex` with its saturation scaled down and a little navy mixed in: the film-stock look (not neon). */
export function quiet(hex: string, sat = 0.6, mix = 0.12): string {
  const [h, s, l] = hexToHsl(hex);
  return mixHex(hslToHex(h, s * sat, l), NAVY, mix);
}

/**
 * The glow's three colours (`--c1`..`--c3`) for the cards on screen: the aurora pick with the saturation pulled back. Only cards at least
 * AURORA_MIN_RATIO visible count; `hovered` (desktop) leads. Always three colours, whatever is on screen.
 */
export function pickGlowColors(cards: GlowCard[], vp: Viewport, hovered?: GlowCard | null): string[] {
  const seen = cards
    .map((c) => ({ id: c.id, ratio: visibleRatio(c, vp), dominant: c.dominant, accent: c.accent }))
    .filter((c) => c.ratio >= AURORA_MIN_RATIO)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const hov = hovered ? { dominant: hovered.dominant, accent: hovered.accent } : null;
  return pickAuroraColors(seen, { hovered: hov }).map((c) => quiet(c));
}

/** The layer's custom properties for the cards on screen. */
export function glowVars(cards: GlowCard[], vp: Viewport, hovered?: GlowCard | null): Record<string, string> {
  const c = pickGlowColors(cards, vp, hovered);
  return { "--c1": c[0], "--c2": c[1], "--c3": c[2] };
}

/** Stable key of a palette (no needless cross-fade when nothing changed). */
export const glowKey = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";");
