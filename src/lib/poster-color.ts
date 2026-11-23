/**
 * Colors from artwork. A poster gives a small palette (dominant, vivid accent, deep shadow) that drives hovers, glows and
 * the whole look of its movie page; a streaming service's logo gives one brand color. Computed once during sync from TMDB's
 * tiny images (w92) and stored: `movies.poster_color` (= dominant), `movies.poster_palette`, `services.brand_color`.
 */
import { decode as decodeJpeg } from "jpeg-js";
import { PNG } from "pngjs";
import { hexToHsl, hslToHex } from "./color";

const BUCKETS_H = 18; // 20° hue buckets

export const NEUTRAL_POSTER_COLOR = "#8f9bb3";

export type PosterPalette = {
  /** A readable mid-tone of the poster's main color. */
  dominant: string;
  /** A vivid highlight: a second hue when the poster has one, else a brighter neighbour of the dominant. */
  accent: string;
  /** A deep, dark version for backgrounds. */
  shadow: string;
};

export const NEUTRAL_PALETTE: PosterPalette = { dominant: NEUTRAL_POSTER_COLOR, accent: "#b7c4e6", shadow: "#141827" };

type Bucket = { h: number; s: number; l: number; w: number };

/**
 * Pixels vote in hue buckets, weighted by saturation and by how far from black / white they are, so a dark poster with
 * a red title beats a big black background. Returns buckets (smoothed weight, best first) and the number of opaque pixels.
 */
function analyze(rgba: ArrayLike<number>): { buckets: Bucket[]; total: number } {
  const weight = new Float64Array(BUCKETS_H);
  const sumS = new Float64Array(BUCKETS_H);
  const sumL = new Float64Array(BUCKETS_H);
  const sumX = new Float64Array(BUCKETS_H); // hue wraps: average on the circle
  const sumY = new Float64Array(BUCKETS_H);
  let total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, l] = rgbHsl(rgba[i], rgba[i + 1], rgba[i + 2]);
    total++;
    if (s < 0.1) continue; // grey says nothing about color
    const mid = 1 - Math.abs(l - 0.5) * 2; // 1 at l=.5, 0 at black / white
    const w = s * mid * mid;
    if (w < 0.004) continue;
    const b = Math.min(BUCKETS_H - 1, Math.floor(h / (360 / BUCKETS_H)));
    weight[b] += w;
    sumS[b] += s * w;
    sumL[b] += l * w;
    sumX[b] += Math.cos((h * Math.PI) / 180) * w;
    sumY[b] += Math.sin((h * Math.PI) / 180) * w;
  }
  const buckets: Bucket[] = [];
  for (let b = 0; b < BUCKETS_H; b++) {
    if (weight[b] === 0) continue;
    // Smooth across neighbours so a hue split over a bucket edge still wins.
    const w = weight[b] + 0.5 * (weight[(b + 1) % BUCKETS_H] + weight[(b + BUCKETS_H - 1) % BUCKETS_H]);
    buckets.push({
      h: ((Math.atan2(sumY[b], sumX[b]) * 180) / Math.PI + 360) % 360,
      s: sumS[b] / weight[b],
      l: sumL[b] / weight[b],
      w,
    });
  }
  buckets.sort((a, b) => b.w - a.w);
  return { buckets, total };
}

function rgbHsl(r: number, g: number, b: number) {
  return hexToHsl(`#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`);
}

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The dominant *colorful* color, nudged into a readable range (saturation ≥ .42, lightness .5–.68). Greyscale → neutral grey. */
export function dominantColor(rgba: ArrayLike<number>): string {
  const { buckets, total } = analyze(rgba);
  // Hardly any colorful pixels: effectively greyscale.
  if (total === 0 || !buckets.length || buckets[0].w < total * 0.02) return NEUTRAL_POSTER_COLOR;
  const { h, s, l } = buckets[0];
  return hslToHex(h, clamp(s, 0.42, 0.85), clamp(l, 0.5, 0.68));
}

export function posterPalette(rgba: ArrayLike<number>): PosterPalette {
  const { buckets, total } = analyze(rgba);
  if (total === 0 || !buckets.length || buckets[0].w < total * 0.02) return NEUTRAL_PALETTE;
  const top = buckets[0];
  const dominant = hslToHex(top.h, clamp(top.s, 0.42, 0.85), clamp(top.l, 0.5, 0.68));
  // A second, clearly different hue with real presence; otherwise a brighter, more saturated neighbour of the dominant.
  const second = buckets.find((b) => hueGap(b.h, top.h) >= 40 && b.w >= top.w * 0.25);
  const accent = second
    ? hslToHex(second.h, clamp(second.s + 0.35, 0.78, 0.95), clamp(second.l, 0.58, 0.66))
    : hslToHex(top.h + 28, clamp(top.s + 0.3, 0.75, 0.95), 0.62);
  const shadow = hslToHex(top.h, clamp(top.s * 0.7, 0.3, 0.55), 0.12);
  return { dominant, accent, shadow };
}

/** Decode TMDB art (JPEG posters, JPEG or PNG logos, told apart by their first bytes). Throws on anything else. */
export function decodePixels(bytes: Uint8Array): ArrayLike<number> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return PNG.sync.read(Buffer.from(bytes)).data;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return decodeJpeg(bytes, { useTArray: true, maxMemoryUsageInMB: 64 }).data;
  throw new Error("unsupported image type");
}

async function fetchPixels(path: string | null | undefined): Promise<ArrayLike<number> | null> {
  if (!path) return null;
  try {
    const res = await fetch(`https://image.tmdb.org/t/p/w92${path}`);
    if (!res.ok) return null;
    return decodePixels(new Uint8Array(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

/** Palette (+ its dominant as the single `poster_color`) from TMDB's w92 poster. Null when there's no poster or fetch/decode fails. */
export async function fetchPosterPalette(posterPath: string | null | undefined): Promise<PosterPalette | null> {
  const px = await fetchPixels(posterPath);
  return px ? posterPalette(px) : null;
}

/** A streaming service's brand color from its logo (null on failure; greyscale logos give the neutral grey). */
export async function fetchLogoColor(logoPath: string | null | undefined): Promise<string | null> {
  const px = await fetchPixels(logoPath);
  return px ? dominantColor(px) : null;
}

/** Accepts only "#rrggbb" (what we store), so it's safe to put in a style attribute. */
export function safeColor(c: string | null | undefined): string | null {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c : null;
}

/** A stored palette, validated (anything malformed → null). */
export function safePalette(p: unknown): PosterPalette | null {
  if (!p || typeof p !== "object") return null;
  const { dominant, accent, shadow } = p as Record<string, unknown>;
  const d = safeColor(dominant as string), a = safeColor(accent as string), s = safeColor(shadow as string);
  return d && a && s ? { dominant: d, accent: a, shadow: s } : null;
}
