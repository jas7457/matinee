/**
 * A movie's dominant poster color: a vivid, mid-tone hex ("#c9433f") that works as a glow / accent on a dark page.
 * Computed once during sync from TMDB's tiny w92 poster and stored in `movies.poster_color`.
 */
import { decode } from "jpeg-js";

const BUCKETS_H = 18; // 20° hue buckets

export const NEUTRAL_POSTER_COLOR = "#8f9bb3";

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const hex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * Pick the dominant *colorful* color from RGBA pixels: pixels vote in hue buckets, weighted by saturation and
 * by how far from black / white they are, so a dark poster with a red title beats a big black background.
 * The winner's average is then nudged into a readable range (saturation ≥ .42, lightness .5–.68).
 * Greyscale posters fall back to a neutral cool grey.
 */
export function dominantColor(rgba: ArrayLike<number>): string {
  const weight = new Float64Array(BUCKETS_H);
  const sumS = new Float64Array(BUCKETS_H);
  const sumL = new Float64Array(BUCKETS_H);
  // Hue wraps: average on the circle.
  const sumX = new Float64Array(BUCKETS_H);
  const sumY = new Float64Array(BUCKETS_H);
  let total = 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, l] = rgbToHsl(rgba[i], rgba[i + 1], rgba[i + 2]);
    total++;
    // Ignore near-black / near-white / grey pixels: they say nothing about the poster's color.
    if (s < 0.1) continue;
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
  if (total === 0) return NEUTRAL_POSTER_COLOR;

  // Smooth across neighbouring buckets so a hue split over a bucket edge still wins.
  let best = -1;
  let bestW = 0;
  for (let b = 0; b < BUCKETS_H; b++) {
    const w = weight[b] + 0.5 * (weight[(b + 1) % BUCKETS_H] + weight[(b + BUCKETS_H - 1) % BUCKETS_H]);
    if (w > bestW) {
      bestW = w;
      best = b;
    }
  }
  // Hardly any colorful pixels: effectively greyscale.
  if (best < 0 || bestW < total * 0.02) return NEUTRAL_POSTER_COLOR;

  const h = ((Math.atan2(sumY[best], sumX[best]) * 180) / Math.PI + 360) % 360;
  const s = sumS[best] / weight[best];
  const l = sumL[best] / weight[best];
  return hslToHex(h, Math.min(0.85, Math.max(0.42, s)), Math.min(0.68, Math.max(0.5, l)));
}

/** Decode a JPEG (TMDB posters) and pick its dominant color. Throws on undecodable data. */
export function dominantColorFromJpeg(bytes: Uint8Array): string {
  const { data } = decode(bytes, { useTArray: true, maxMemoryUsageInMB: 64 });
  return dominantColor(data);
}

/** Fetch TMDB's w92 poster and compute its color. Returns null when there's no poster or the fetch/decode fails. */
export async function fetchPosterColor(posterPath: string | null | undefined): Promise<string | null> {
  if (!posterPath) return null;
  try {
    const res = await fetch(`https://image.tmdb.org/t/p/w92${posterPath}`);
    if (!res.ok) return null;
    return dominantColorFromJpeg(new Uint8Array(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

/** Accepts only "#rrggbb" (what we store), so it's safe to put in a style attribute. */
export function safeColor(c: string | null | undefined): string | null {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c : null;
}
