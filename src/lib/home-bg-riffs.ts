/**
 * Design lab only (`?bg=aurora-soft|aurora-spotlight|aurora-edges|aurora-band|aurora-grain`): riffs on the aurora, i.e. different takes on
 * "the page background takes its colour from the posters on screen". Pure colour / placement logic here (unit tested); the layer that
 * applies it is src/components/home-bg/riffs.tsx and the `.hbg-riff*` CSS.
 *
 * Every function gets the cards that are on screen with their rectangles (viewport px, read once after scrolling settles, never per
 * frame) and returns CSS custom properties for a "slot" (a layer that is cross-faded in). All colours go through `washColor` /
 * `quiet`, i.e. they are mixed toward the Midnight navy, so text on top stays legible however loud a poster is.
 */
import { hexToHsl, hslToHex } from "./color";
import { NAVY, cardColor, mixHex, pickAuroraColors, washColor, type RiffVariant } from "./home-bg";

export type Viewport = { w: number; h: number; scrollY: number };
/** A poster card on screen: its colours and its rectangle in viewport pixels. */
export type RiffCard = { id: string; dominant?: string | null; accent?: string | null; x: number; y: number; w: number; h: number };
export type RiffVars = Record<string, string>;

/** How much of the card is inside the viewport, 0–1. */
export function visibleRatio(c: Pick<RiffCard, "x" | "y" | "w" | "h">, vp: Pick<Viewport, "w" | "h">): number {
  if (c.w <= 0 || c.h <= 0) return 0;
  const w = Math.min(c.x + c.w, vp.w) - Math.max(c.x, 0);
  const h = Math.min(c.y + c.h, vp.h) - Math.max(c.y, 0);
  return w <= 0 || h <= 0 ? 0 : (w * h) / (c.w * c.h);
}

/** A card must be at least this visible to take part (a poster peeking in from under the header doesn't tint the page). */
export const RIFF_MIN_RATIO = 0.5;
/** Cards whose tops are this close (px) are one row. */
const ROW_TOLERANCE = 24;

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** Where nothing on screen has a usable colour: the site's own periwinkle, washed. */
export const RIFF_FALLBACK = washColor("#6a7bff", 0.58);

type Weighted = { hex: string; weight: number };

/** Poster colours grouped by hue (within 32°), strongest group first (ties: lower hue first, so the result never depends on order). */
export function colorClusters(items: Weighted[]): Weighted[] {
  const out: (Weighted & { hue: number })[] = [];
  for (const it of items) {
    const hue = hexToHsl(it.hex)[0];
    const near = out.find((k) => hueGap(k.hue, hue) < 32);
    if (near) near.weight += it.weight;
    else out.push({ hex: it.hex, hue, weight: it.weight });
  }
  out.sort((a, b) => b.weight - a.weight || a.hue - b.hue);
  return out.map(({ hex, weight }) => ({ hex, weight }));
}

const byId = (a: RiffCard, b: RiffCard) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

type Seen = RiffCard & { ratio: number };

function onScreen(cards: RiffCard[], vp: Viewport, min = RIFF_MIN_RATIO): Seen[] {
  return cards
    .map((c) => ({ ...c, ratio: visibleRatio(c, vp) }))
    .filter((c) => c.ratio >= min)
    .sort(byId);
}

/** The best colour of a set of cards (most visible hue wins), or null when none has a usable poster colour. */
function leadHex(cards: Seen[]): string | null {
  const items: Weighted[] = [];
  for (const c of cards) {
    const hex = cardColor(c);
    if (hex) items.push({ hex, weight: c.ratio });
  }
  return colorClusters(items)[0]?.hex ?? null;
}

/** Groups cards (any order) into rows by their top edge, top row first. */
export function rowsOf<T extends Pick<RiffCard, "x" | "y">>(cards: T[]): T[][] {
  const sorted = [...cards].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  for (const c of sorted) {
    const row = rows[rows.length - 1];
    if (row && c.y - row[0].y < ROW_TOLERANCE) row.push(c);
    else rows.push([c]);
  }
  return rows;
}

/** `hex` with its saturation scaled down and a little navy mixed in: the film-stock look of aurora-grain. */
export function quiet(hex: string, sat = 0.6, mix = 0.12): string {
  const [h, s, l] = hexToHsl(hex);
  return mixHex(hslToHex(h, s * sat, l), NAVY, mix);
}

// --- aurora-soft -------------------------------------------------------------------------------------------------------------

/**
 * ONE colour for one large, barely-there wash: the top-most row that is on screen decides (its strongest hue); when that row has no
 * colour (black / white posters) the other visible rows do; else the fallback. Mixed further toward the navy than the aurora.
 */
export function pickSoftColor(cards: RiffCard[], vp: Viewport): string {
  const seen = onScreen(cards, vp);
  const top = rowsOf(seen)[0] ?? [];
  const hex = leadHex(top) ?? leadHex(seen);
  return hex ? washColor(hex, 0.4) : RIFF_FALLBACK;
}

// --- aurora-spotlight --------------------------------------------------------------------------------------------------------

export type Spotlight = { color: string; x: number; y: number; size: number };

/**
 * The glow behind one card: the hovered card (desktop) when it has a colour, else the card nearest the middle of the screen that is
 * (almost) fully visible and has a colour. `x` / `y` are the card's centre in PAGE pixels (so the glow scrolls with its card),
 * `size` the glow's diameter. Null when no poster on screen has a colour.
 */
export function pickSpotlight(cards: RiffCard[], vp: Viewport, hovered?: RiffCard | null): Spotlight | null {
  const at = (c: RiffCard, hex: string): Spotlight => ({
    color: washColor(hex, 0.22),
    x: Math.round(c.x + c.w / 2),
    y: Math.round(c.y + c.h / 2 + vp.scrollY),
    size: Math.round(Math.min(1100, Math.max(440, c.h * 2.5))),
  });
  const hov = hovered ? cardColor(hovered) : null;
  if (hovered && hov && visibleRatio(hovered, vp) >= 0.3) return at(hovered, hov);
  const cx = vp.w / 2;
  const cy = vp.h / 2;
  let best: { c: RiffCard; hex: string; d: number } | null = null;
  for (const c of onScreen(cards, vp, 0.85)) {
    const hex = cardColor(c);
    if (!hex) continue;
    const d = Math.hypot(c.x + c.w / 2 - cx, c.y + c.h / 2 - cy);
    if (!best || d < best.d - 0.5) best = { c, hex, d };
  }
  return best ? at(best.c, best.hex) : null;
}

// --- aurora-edges ------------------------------------------------------------------------------------------------------------

/**
 * Two colours, one per side of the screen (TV ambilight): each side is voted by the cards, the ones nearer that edge counting more
 * (the outer columns of the grid matter most). A side with no colour borrows the other's, else the fallback.
 */
export function pickEdgeColors(cards: RiffCard[], vp: Viewport): { left: string; right: string } {
  const seen = onScreen(cards, vp);
  const side = (edgeX: number): string | null => {
    const items: Weighted[] = [];
    for (const c of seen) {
      const hex = cardColor(c);
      if (!hex) continue;
      const near = 1 - Math.min(1, Math.abs(c.x + c.w / 2 - edgeX) / (vp.w * 0.6));
      const weight = c.ratio * near;
      if (weight > 0) items.push({ hex, weight });
    }
    return colorClusters(items)[0]?.hex ?? null;
  };
  const l = side(0);
  const r = side(vp.w);
  const wash = (hex: string | null) => (hex ? washColor(hex, 0.36) : RIFF_FALLBACK);
  return { left: wash(l ?? r), right: wash(r ?? l) };
}

// --- aurora-band -------------------------------------------------------------------------------------------------------------

export type Band = { top: number; height: number; gradient: string };

/**
 * A soft horizontal band behind the row nearest the middle of the screen. Its colour runs left to right through the row's posters (one
 * stop per poster that has a colour, at that poster's x), so every column is tinted by its own poster. `top` is in PAGE pixels (the
 * band belongs to its row and scrolls with it), `height` includes the soft feathering above and below.
 */
export function pickBand(cards: RiffCard[], vp: Viewport): Band | null {
  const rows = rowsOf(onScreen(cards, vp));
  if (!rows.length) return null;
  const mid = vp.h / 2;
  const rowH = (r: Seen[]) => Math.max(...r.map((c) => c.h));
  const rowMid = (r: Seen[]) => r[0].y + rowH(r) / 2;
  const row = rows.reduce((a, b) => (Math.abs(rowMid(b) - mid) < Math.abs(rowMid(a) - mid) - 0.5 ? b : a));
  const stops = [...row]
    .sort((a, b) => a.x - b.x || byId(a, b))
    .flatMap((c) => {
      const hex = cardColor(c);
      return hex ? [{ color: washColor(hex, 0.3), at: Math.round(((c.x + c.w / 2) / vp.w) * 1000) / 10 }] : [];
    });
  const list = stops.length === 0 ? [RIFF_FALLBACK, RIFF_FALLBACK] : stops.length === 1 ? [stops[0].color, stops[0].color] : stops.map((s) => `${s.color} ${s.at}%`);
  const h = rowH(row);
  const pad = Math.round(h * 0.5);
  return { top: Math.round(row[0].y + vp.scrollY - pad), height: Math.round(h + pad * 2), gradient: `linear-gradient(90deg, ${list.join(", ")})` };
}

// --- aurora-grain ------------------------------------------------------------------------------------------------------------

/** The aurora's three blobs, with the saturation pulled back (film stock, not neon). */
export function pickGrainColors(cards: RiffCard[], vp: Viewport, hovered?: RiffCard | null): string[] {
  const seen = onScreen(cards, vp, 0.35).map((c) => ({ id: c.id, ratio: c.ratio, dominant: c.dominant, accent: c.accent }));
  const hov = hovered ? { dominant: hovered.dominant, accent: hovered.accent } : null;
  return pickAuroraColors(seen, { hovered: hov }).map((c) => quiet(c));
}

// --- one entry point ---------------------------------------------------------------------------------------------------------

/** The slot's CSS custom properties for a variant, or null when there is nothing to show (spotlight / band with no usable poster). */
export function riffVars(variant: RiffVariant, cards: RiffCard[], vp: Viewport, hovered?: RiffCard | null): RiffVars | null {
  switch (variant) {
    case "aurora-soft":
      return { "--c1": pickSoftColor(cards, vp) };
    case "aurora-spotlight": {
      const s = pickSpotlight(cards, vp, hovered);
      return s ? { "--g": s.color, "--sx": `${s.x}px`, "--sy": `${s.y}px`, "--ss": `${s.size}px` } : null;
    }
    case "aurora-edges": {
      const e = pickEdgeColors(cards, vp);
      return { "--l": e.left, "--r": e.right };
    }
    case "aurora-band": {
      const b = pickBand(cards, vp);
      return b ? { "--by": `${b.top}px`, "--bh": `${b.height}px`, "--band": b.gradient } : null;
    }
    case "aurora-grain": {
      const c = pickGrainColors(cards, vp, hovered);
      return { "--c1": c[0], "--c2": c[1], "--c3": c[2] };
    }
  }
}

/** Stable key of a slot's vars (no needless cross-fade when nothing changed); "" = nothing shown. */
export const riffKey = (v: RiffVars | null) => (v ? Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";") : "");
