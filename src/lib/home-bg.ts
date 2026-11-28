/**
 * Design-lab only: a livelier page background for the browse pages (At Home, In Theaters, TV), previewed with `?bg=aurora|lobby|wall|aurora-soft|aurora-spotlight|aurora-edges|aurora-band|aurora-grain`.
 * It is NOT a user setting and not part of the product: with no (or any other) value the pages look exactly as before.
 * The param is read on the server for one page load. While you stay on the page it is kept by the filter bar / Now-Coming soon
 * switch (those rewrite the query string, so the preview survives filtering); every link, sign-in return address and nav tab drops it
 * (`withoutLabParams` in lab-params.ts).
 *
 * Pure helpers here (parsing, the aurora colour pick, the day-stable lobby pick) so they can be unit tested.
 */
import { hexToHsl, hslToHex, hexToRgb } from "./color";

export const BG_PARAM = "bg";

/** The aurora riffs (src/lib/home-bg-riffs.ts): different takes on "the background takes its colour from the posters on screen". */
export const RIFF_VARIANTS = ["aurora-soft", "aurora-spotlight", "aurora-edges", "aurora-band", "aurora-grain"] as const;
export type RiffVariant = (typeof RIFF_VARIANTS)[number];

export type HomeBgVariant = "aurora" | "lobby" | "wall" | RiffVariant;

const VARIANTS: readonly string[] = ["aurora", "lobby", "wall", ...RIFF_VARIANTS];

export const isRiff = (v: HomeBgVariant | null): v is RiffVariant => !!v && (RIFF_VARIANTS as readonly string[]).includes(v);

/** The variants that read the posters' colours (the cards then carry `data-hbg*`): the aurora and every riff. */
export const usesPosterColors = (v: HomeBgVariant | null): boolean => v === "aurora" || isRiff(v);

/** `?bg=` → a variant, or null (off) for anything else, including repeated or odd-cased values. */
export function parseHomeBg(raw: string | string[] | null | undefined): HomeBgVariant | null {
  if (typeof raw !== "string") return null;
  return VARIANTS.includes(raw) ? (raw as HomeBgVariant) : null;
}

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

/** Stable key of a palette (no needless cross-fade when the colours didn't change). */
export const auroraKey = (colors: string[]) => colors.join("|");

/** FNV-1a, 32 bit: a tiny stable string hash. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The lobby's top pick: one of the candidates (already the most popular new titles of the page's scope), chosen by the day, so it is the
 * same title for everyone all day (and across reloads, filters and pages of that scope) and rotates through the shortlist day by day.
 * Candidates are ordered by id first, so a popularity reshuffle during the day doesn't change the pick.
 */
export function pickDaily<T extends { tmdbId: number }>(candidates: T[], day: string, salt = ""): T | null {
  if (!candidates.length) return null;
  const sorted = [...candidates].sort((a, b) => a.tmdbId - b.tmdbId);
  return sorted[hash(`${day}:${salt}`) % sorted.length];
}

/** The wall's posters: the list's first posters that have artwork, distinct, up to `max`. */
export function wallPosters<T extends { tmdbId: number; posterPath: string | null }>(items: T[], max = 18): { tmdbId: number; posterPath: string }[] {
  const out: { tmdbId: number; posterPath: string }[] = [];
  const seen = new Set<number>();
  for (const it of items) {
    if (!it.posterPath || seen.has(it.tmdbId)) continue;
    seen.add(it.tmdbId);
    out.push({ tmdbId: it.tmdbId, posterPath: it.posterPath });
    if (out.length >= max) break;
  }
  return out;
}
