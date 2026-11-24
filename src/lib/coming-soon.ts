/**
 * "Coming soon" display helpers, pure (shared by server and browser; no clock except the `today` passed in).
 * Weeks run Friday to Thursday (movies open on Fridays): "This week" is the Fri–Thu span that contains today, "Next week" the
 * one after, later ones are named by their Friday ("Fri, Dec 5").
 */
import { daysBetween, addDays, fmtShort } from "./format";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 0 = Sunday … 6 = Saturday, for "YYYY-MM-DD" (timezone-free). */
export function weekday(d: string): number {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}

/** The Friday that starts the Friday–Thursday week containing `d`. */
export function weekStart(d: string): string {
  return addDays(d, -((weekday(d) - 5 + 7) % 7));
}

/** The group of movies whose announced date is today or already past but which haven't arrived yet (release-day gap). */
export const OUT_NOW = "Out now";

/** "This week" / "Next week" / "Fri, Dec 5" (+ the year when it isn't this year's); "Out now" for a date that has come. */
export function weekLabel(d: string, today: string): string {
  if (d <= today) return OUT_NOW;
  const start = weekStart(d);
  const diff = daysBetween(weekStart(today), start);
  if (diff <= 0) return "This week";
  if (diff === 7) return "Next week";
  const [y, m, day] = start.split("-").map(Number);
  return `${WEEKDAYS[5]}, ${MONTHS[m - 1]} ${day}${y !== Number(today.slice(0, 4)) ? `, ${y}` : ""}`;
}

/** "Fri Dec 5" (+ ", 2027" in another year). */
export function weekdayDate(d: string, today: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${WEEKDAYS[weekday(d)]} ${MONTHS[m - 1]} ${day}${y !== Number(today.slice(0, 4)) ? `, ${y}` : ""}`;
}

/**
 * A date that has come but whose movie hasn't arrived (release-day gap): "Out today", or "Out Nov 24 · arriving on services" /
 * "… · arriving in theaters" for a past day. `short`: just "Out today" / "Out Nov 24" (the poster chip).
 */
export function outLabel(d: string, today: string, kind: "theaters" | "home", short = false): string {
  if (d >= today) return "Out today";
  const date = fmtShort(d, today);
  return short ? `Out ${date}` : `Out ${date} · arriving ${kind === "home" ? "on services" : "in theaters"}`;
}

/** The date on a Coming soon poster: "Tomorrow", "In 3 days" within the week, otherwise "Fri Dec 5"; "Out today" / "Out Nov 24" once it has come. */
export function soonChip(d: string, today: string, kind: "theaters" | "home" = "home"): string {
  const n = daysBetween(today, d);
  if (n <= 0) return outLabel(d, today, kind, true);
  if (n === 1) return "Tomorrow";
  if (n <= 6) return `In ${n} days`;
  return weekdayDate(d, today);
}

/** "On Netflix · Dec 12" for a streaming premiere, "Digital · Dec 9" for a plain digital date (rent / buy). Never a guessed date. */
export function homeSoonText(d: string, serviceName: string | null, today?: string): string {
  const date = fmtShort(d, today);
  return serviceName ? `On ${serviceName} · ${date}` : `Digital · ${date}`;
}

/** Movie page: "In theaters Dec 5" / "On Netflix Dec 12" / "Digital Dec 9" (full year when it isn't this year's). */
export function comingLine(kind: "theaters" | "home", d: string, serviceName: string | null, today?: string): string {
  const date = fmtShort(d, today);
  if (kind === "theaters") return `In theaters ${date}`;
  return serviceName ? `On ${serviceName} ${date}` : `Digital ${date}`;
}
