/**
 * Where a movie stands right now, for the movie page (one place, so every page words it the same way).
 *   theaters: in US theaters (flag set by the daily theaters step), not streaming yet
 *   theaters+home: in theaters and also available at home
 *   home: available at home, not in theaters
 *   upcoming: a home date is announced and still ahead
 *   none: none of the above
 */
import { fmtShort, todayUS } from "./format";

export type MovieStatus = "theaters" | "theaters+home" | "home" | "upcoming" | "none";

export function movieStatus(
  m: { inTheaters: boolean; isAvailable: boolean; homeReleaseDate: string | null },
  today: string = todayUS(),
): MovieStatus {
  if (m.inTheaters) return m.isAvailable ? "theaters+home" : "theaters";
  if (m.isAvailable) return "home";
  return m.homeReleaseDate && m.homeReleaseDate > today ? "upcoming" : "none";
}

/** "In theaters now · opened Nov 20" (null when it isn't in theaters). */
export function theatersLine(m: { inTheaters: boolean; usTheatricalDate: string | null }, today: string = todayUS()): string | null {
  if (!m.inTheaters) return null;
  return m.usTheatricalDate ? `In theaters now · opened ${fmtShort(m.usTheatricalDate, today)}` : "In theaters now";
}
