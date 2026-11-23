/** Small color toolkit: hex ↔ HSL, WCAG contrast, and "nudge until it passes". Pure (no I/O). */

export type HSL = [h: number, s: number, l: number];

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHsl(r: number, g: number, b: number): HSL {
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

export function hslToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const hex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export const hexToHsl = (hex: string): HSL => rgbToHsl(...hexToRgb(hex));

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1–21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Move `color`'s lightness (keeping hue and saturation) until it has at least `min` contrast against every color in `against`.
 * Goes lighter when the backgrounds are dark, darker when they're light. Returns the nudged color.
 */
export function ensureContrast(color: string, against: string[], min = 4.5): string {
  const ok = (c: string) => against.every((bg) => contrast(c, bg) >= min);
  if (ok(color)) return color;
  const [h, s, l] = hexToHsl(color);
  const lighter = against.every((bg) => luminance(bg) < 0.4);
  for (let i = 1; i <= 100; i++) {
    const next = hslToHex(h, s, Math.min(1, Math.max(0, l + (lighter ? i : -i) * 0.01)));
    if (ok(next)) return next;
  }
  return lighter ? "#ffffff" : "#000000";
}

/** The better of near-black / white text on `bg`, nudged until it reaches `min` (it always can for one of them). */
export function readableOn(bg: string, min = 4.5): string {
  const dark = "#0b0d18";
  return contrast(dark, bg) >= contrast("#ffffff", bg) ? ensureContrast(dark, [bg], min) : ensureContrast("#ffffff", [bg], min);
}
