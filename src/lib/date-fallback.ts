/**
 * Dates borrowed from the reference country (the US) are marked wherever a person in another country sees them: Canada's TMDB data often has no
 * digital / physical date, so the US one stands in (docs/country-plan.md §4.2). A US viewer never sees a marker. Chips and poster lines get
 * an asterisk (+ screen-reader text) and a footnote under the page; running text says "(US date)". No tooltips.
 */
import { COUNTRIES, REFERENCE_COUNTRY, type CountryCode } from "./countries";

/** "US date". */
export const fallbackLabel = (): string => `${COUNTRIES[REFERENCE_COUNTRY].adjective} date`;
/** " (US date)": appended to a date in running text. */
export const fallbackSuffix = (): string => ` (${fallbackLabel()})`;
/** "* US date: no Canadian date announced yet" (the footnote under a list; null for the reference country, which has no fallbacks). */
export function fallbackFootnote(viewer: CountryCode): string | null {
  if (viewer === REFERENCE_COUNTRY) return null;
  return `* ${fallbackLabel()}: no ${COUNTRIES[viewer].adjective} date announced yet`;
}

/**
 * Does the date a movie card shows come from the reference country? (In Theaters dates are never borrowed.) An old movie's chip is only
 * its release YEAR; when that year is the theatrical year of this country's own theatrical date, nothing is borrowed in what is shown.
 */
export function cardUsesFallback(
  m: { homeFallback?: boolean; homeLabel?: string; usTheatricalDate?: string | null; soon?: { kind: "theaters" | "home"; fallback: boolean } | null },
  scope: "home" | "theaters" | "tv" = "home",
): boolean {
  if (m.soon) return m.soon.kind === "home" && m.soon.fallback;
  if (scope !== "home" || !m.homeFallback) return false;
  const yearFromOwnTheatrical = !!m.usTheatricalDate && /^\d{4}$/.test(m.homeLabel ?? "") && m.homeLabel === m.usTheatricalDate.slice(0, 4);
  return !yearFromOwnTheatrical;
}
