/**
 * The SQL side of "Coming soon" (shared by the page queries and the ratings queue): which movies have an announced date that still
 * counts. A date counts while it is ahead, and on its day and for `arrivalGraceDays` after it while the movie hasn't arrived
 * (release-day gap: the date has come but the movie isn't in theaters / on a service yet, so it stays as "Out today").
 *
 *  - In Theaters: not yet flagged `in_theaters` (once flagged it is in "Now").
 *  - At Home: not available on a US service, except a streaming premiere on a named service (`upcoming_home_service`): the movie
 *    may already be at home elsewhere, and the sync clears the date once it is on that service.
 */
import { and, gt, gte, eq, isNotNull, lte, or, type SQL } from "drizzle-orm";
import { movies } from "../db/schema";
import { SYNC_CONFIG } from "../sync/config";
import { addDays, todayUS } from "./format";

export type SoonScope = "home" | "theaters";

/** The announced-date column of a Coming soon list. */
export const soonDateColumn = (scope: SoonScope) => (scope === "theaters" ? movies.upcomingTheatricalDate : movies.upcomingHomeDate);

/** Movies on this Coming soon list today (`today` = the US date). */
export function soonCond(scope: SoonScope, today: string = todayUS()): SQL {
  const col = soonDateColumn(scope);
  const from = addDays(today, -SYNC_CONFIG.upcoming.arrivalGraceDays);
  const notArrived = scope === "theaters" ? eq(movies.inTheaters, false) : or(eq(movies.isAvailable, false), isNotNull(movies.upcomingHomeService))!;
  return or(gt(col, today), and(gte(col, from), lte(col, today), notArrived))!;
}
