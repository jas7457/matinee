/**
 * The SQL side of "Coming soon" (shared by the page queries and the ratings queue): which movies have an announced date that still
 * counts. A date counts while it is ahead, and on its day and for `arrivalGraceDays` after it while the movie hasn't arrived
 * (release-day gap: the date has come but the movie isn't in theaters / on a service yet, so it stays as "Out today").
 *
 *  - In Theaters: not yet flagged `in_theaters` (once flagged it is in "Now").
 *  - At Home: only movies not yet available at home ANYWHERE in the US (stream, rent or buy). A streaming premiere for a movie that is
 *    already at home elsewhere (e.g. "coming to Netflix" months after its digital release) is not "coming soon": the movie is in Now.
 *    The owner's rule: the first date it could be watched at home is the one that counts.
 */
import { and, gt, gte, eq, lte, or, type AnyColumn, type SQL } from "drizzle-orm";
import { movies, titleCountry } from "../db/schema";
import { SYNC_CONFIG } from "../sync/config";
import { addDays, todayUS } from "./format";

export type SoonScope = "home" | "theaters";

/** The columns a Coming soon list reads: the legacy US ones on `movies` (the sync's queues) or one country's row in `title_country` (the pages). */
type SoonColumns = { upcomingTheatricalDate: AnyColumn; upcomingHomeDate: AnyColumn; inTheaters: AnyColumn; isAvailable: AnyColumn };
const LEGACY: SoonColumns = movies;
const COUNTRY: SoonColumns = titleCountry;

/** The announced-date column of a Coming soon list. */
export const soonDateColumn = (scope: SoonScope, c: SoonColumns = LEGACY) => (scope === "theaters" ? c.upcomingTheatricalDate : c.upcomingHomeDate);

function cond(c: SoonColumns, scope: SoonScope, today: string): SQL {
  const col = soonDateColumn(scope, c);
  const from = addDays(today, -SYNC_CONFIG.upcoming.arrivalGraceDays);
  if (scope === "theaters") return or(gt(col, today), and(gte(col, from), lte(col, today), eq(c.inTheaters, false)))!;
  return and(eq(c.isAvailable, false), gte(col, from))!;
}

/** Movies on this Coming soon list today (`today` = the date in the country's own calendar), from the legacy US columns on `movies` (the sync's ratings queue). */
export function soonCond(scope: SoonScope, today: string = todayUS()): SQL {
  return cond(LEGACY, scope, today);
}

/** The same rule for one country's row (`title_country`, joined by the caller): the pages' Coming soon lists. */
export function soonCondCountry(scope: SoonScope, today: string): SQL {
  return cond(COUNTRY, scope, today);
}

/** The announced-date column of a Coming soon list in `title_country`. */
export const soonDateColumnCountry = (scope: SoonScope) => soonDateColumn(scope, COUNTRY);
