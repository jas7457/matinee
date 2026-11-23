/**
 * A movie page's look, derived from its poster palette: tinted card surfaces, hairlines, an accent for buttons and links,
 * a heading tint. Output is a map of CSS custom properties that override the site tokens inside the page (the header and
 * footer keep the site's coral). Every text/background pair that matters is checked against WCAG AA and nudged if it fails.
 */
import { contrast, ensureContrast, hexToHsl, hexToRgb, hslToHex, readableOn } from "./color";
import { NEUTRAL_PALETTE, type PosterPalette } from "./poster-color";

/** Site tokens the theme builds on (kept in sync with :root in globals.css). */
export const BASE = { bg: "#090d20", fg: "#f2f4ff", fg2: "#b6bde6", fg3: "#8089bd" };

const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${r} ${g} ${b} / ${a})`;
};

export type MovieTheme = {
  vars: Record<string, string>;
  /** Resolved solid colors, for tests and for places that need a color value rather than a variable. */
  solid: { s1: string; s2: string; s3: string; accent: string; accentHi: string; onAccent: string; heading: string; fg2: string; fg3: string; dominant: string };
};

export function buildMovieTheme(palette: PosterPalette | null): MovieTheme {
  const p = palette ?? NEUTRAL_PALETTE;
  const [dh] = hexToHsl(p.dominant);
  const [sh, ss] = hexToHsl(p.shadow);
  const cardS = Math.min(0.42, Math.max(0.22, ss));
  // Dark, tinted surfaces: light text always has ≥ ~10:1 on them.
  const s1 = hslToHex(sh, cardS, 0.1);
  const s2 = hslToHex(sh, cardS, 0.145);
  const s3 = hslToHex(sh, cardS, 0.2);
  const darkest = [BASE.bg, s1, s2, s3];

  const accent = ensureContrast(p.accent, darkest, 4.5);
  const accentHi = ensureContrast(hslToHex(...(([h, s, l]) => [h, s, Math.min(0.85, l + 0.1)] as [number, number, number])(hexToHsl(accent))), darkest, 4.5);
  const onAccent = readableOn(accent);
  const heading = ensureContrast(hslToHex(dh, 0.7, 0.84), darkest, 7);
  // Secondary / tertiary text take a hint of the poster's hue, then are lifted until they pass on the lightest surface.
  const fg2 = ensureContrast(hslToHex(dh, 0.28, 0.78), [s3], 4.5);
  const fg3 = ensureContrast(hslToHex(dh, 0.2, 0.62), [s3], 4.5);

  return {
    vars: {
      "--s1": s1,
      "--s2": s2,
      "--s3": s3,
      "--line": rgba(p.dominant, 0.16),
      "--line-2": rgba(p.dominant, 0.26),
      "--line-3": rgba(p.dominant, 0.4),
      "--accent": accent,
      "--accent-hi": accentHi,
      "--accent-2": p.dominant,
      "--on-accent": onAccent,
      "--heading": heading,
      "--fg-2": fg2,
      "--fg-3": fg3,
      "--dominant": p.dominant,
      "--shadow-tone": p.shadow,
    },
    solid: { s1, s2, s3, accent, accentHi, onAccent, heading, fg2, fg3, dominant: p.dominant },
  };
}

/** Exported for tests: does every pair that carries text pass AA? */
export function themeFailures(t: MovieTheme): string[] {
  const { s1, s2, s3, accent, onAccent, heading, fg2, fg3 } = t.solid;
  const checks: [string, number, number][] = [
    ["fg on s1", contrast(BASE.fg, s1), 4.5],
    ["fg on s3", contrast(BASE.fg, s3), 4.5],
    ["fg2 on s3", contrast(fg2, s3), 4.5],
    ["fg3 on s3", contrast(fg3, s3), 4.5],
    ["accent on s3", contrast(accent, s3), 4.5],
    ["accent on s2", contrast(accent, s2), 4.5],
    ["accent on bg", contrast(accent, BASE.bg), 4.5],
    ["onAccent on accent", contrast(onAccent, accent), 4.5],
    ["heading on s1", contrast(heading, s1), 4.5],
  ];
  return checks.filter(([, c, min]) => c < min).map(([n, c]) => `${n}: ${c.toFixed(2)}`);
}
