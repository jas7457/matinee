/**
 * Design-lab only: a pinned (fixed) backdrop on the movie and TV pages, previewed with `?backdrop=soft|medium|strong|morph`.
 * It is NOT a user setting and not part of the product: with no (or any other) value the pages look exactly as before.
 * The param is read on the server for the one page load and is never copied into links (`withoutLabParams` is applied wherever
 * the current URL is used as a return address, e.g. `/sign-in?next=`).
 */
import { BG_PARAM } from "./home-bg";

export const BACKDROP_PARAM = "backdrop";

/** Every design-lab query param: `?backdrop=` (movie / TV pages) and `?bg=` (the browse pages' background, see home-bg.ts). */
const LAB_PARAMS = [BACKDROP_PARAM, BG_PARAM];

export type BackdropVariant = "soft" | "medium" | "strong" | "morph";

/**
 * The variants. `strength` = how visible the pinned layer is once you are past the hero; `blur` = CSS blur (px) applied once to
 * a w780 copy; `bright` = brightness of the image; `tint` = how much of the navy / shadow-tone mix is laid over it.
 * `morph` is a different mechanism (the hero's own image stays fixed and turns into the ambient background while the hero scrolls
 * past): its numbers are the END state, kept equal to `medium` on purpose so the two can be compared.
 */
export const BACKDROP_VARIANTS: Record<BackdropVariant, { strength: number; blur: number; bright: number; tint: number }> = {
  soft: { strength: 0.18, blur: 38, bright: 0.85, tint: 0.35 },
  medium: { strength: 0.26, blur: 20, bright: 0.9, tint: 0.28 },
  strong: { strength: 0.35, blur: 9, bright: 0.95, tint: 0.22 },
  morph: { strength: 0.26, blur: 20, bright: 0.9, tint: 0.28 },
};

/** `?backdrop=` → a variant, or null (off) for anything else, including repeated or odd-cased values. */
export function parseBackdropVariant(raw: string | string[] | null | undefined): BackdropVariant | null {
  if (typeof raw !== "string") return null;
  return raw === "soft" || raw === "medium" || raw === "strong" || raw === "morph" ? raw : null;
}

/** A path + query (or full URL) without the lab params, so it can't travel into a sign-in return address or any other link. */
export function withoutLabParams(href: string): string {
  const q = href.indexOf("?");
  if (q === -1) return href;
  const hashAt = href.indexOf("#", q);
  const query = href.slice(q + 1, hashAt === -1 ? undefined : hashAt);
  const hash = hashAt === -1 ? "" : href.slice(hashAt);
  const params = new URLSearchParams(query);
  if (!LAB_PARAMS.some((k) => params.has(k))) return href;
  for (const k of LAB_PARAMS) params.delete(k);
  const rest = params.toString();
  return href.slice(0, q) + (rest ? `?${rest}` : "") + hash;
}
