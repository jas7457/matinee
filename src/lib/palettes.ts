/**
 * Color palettes. The tokens themselves live in src/app/globals.css (`[data-palette="…"]`).
 * Pick one with `?palette=<name>`; it's remembered in a cookie. Default: midnight.
 */
export const PALETTE_COOKIE = "matinee_palette";

export const PALETTES = [
  { name: "midnight", label: "Midnight", swatches: ["#0a0f26", "#ff4d7d", "#46e0c8"] },
  { name: "aubergine", label: "Aubergine", swatches: ["#170a24", "#ff8a3d", "#ff5fa2"] },
  { name: "lagoon", label: "Lagoon", swatches: ["#041b1f", "#ff6b57", "#ffd27a"] },
] as const;
export type PaletteName = (typeof PALETTES)[number]["name"];
export const DEFAULT_PALETTE: PaletteName = "midnight";

/**
 * Runs in <head> before first paint (so there's no flash and the page can stay prerendered):
 * `?palette=` wins and is saved to the cookie; otherwise the cookie; otherwise the default.
 */
export const PALETTE_SCRIPT = `(function(){try{var ok=${JSON.stringify(Object.fromEntries(PALETTES.map((p) => [p.name, 1])))},n=null,m=location.search.match(/[?&]palette=([a-z]+)/);if(m&&ok[m[1]]){n=m[1];document.cookie="${PALETTE_COOKIE}="+n+"; path=/; max-age=31536000; samesite=lax"}else{var c=document.cookie.match(/(?:^|; )${PALETTE_COOKIE}=([^;]*)/);if(c&&ok[c[1]])n=c[1]}document.documentElement.setAttribute("data-palette",n||"${DEFAULT_PALETTE}")}catch(e){}})()`;

/** Browser only: switch palette now and remember it. */
export function applyPalette(name: PaletteName) {
  document.documentElement.setAttribute("data-palette", name);
  document.cookie = `${PALETTE_COOKIE}=${name}; path=/; max-age=31536000; samesite=lax`;
}
