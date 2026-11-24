/** Pure display formatting shared by server and client components (dates, runtimes, review counts). */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Days since 1970-01-01 for a "YYYY-MM-DD" date (timezone-free, so differences are whole days). */
function dayNumber(d: string): number {
  const [y, m, day] = d.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, day) / 86_400_000);
}

/** Whole days from `a` to `b` ("YYYY-MM-DD"). */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

/** Today in US Eastern time as "YYYY-MM-DD": release dates are US dates. */
export function todayUS(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

/** The US (Eastern) calendar day of an instant, "YYYY-MM-DD": what "today" and "yesterday" mean for people here (UTC would call an evening in New York tomorrow). */
export function usDay(d: Date): string {
  return todayUS(d);
}

/** "YYYY-MM-DD" shifted by whole days. */
export function addDays(d: string, n: number): string {
  return new Date((dayNumber(d) + n) * 86_400_000).toISOString().slice(0, 10);
}

/** "Nov 20, 2026" */
export function fmtDate(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

/** "Nov 20" (adds the year only if it isn't `today`'s year). */
export function fmtShort(d: string | null, today: string = todayUS()) {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}${y !== Number(today.slice(0, 4)) ? `, ${y}` : ""}`;
}

/**
 * The home-release chip on a poster: "Today", "Yesterday", "3 days ago" for the last week, otherwise "Nov 20".
 * A date in the future reads "Tomorrow" or the date. `recent` = within the last 7 days (the "New this week" window).
 */
export function homeChip(d: string | null, today: string = todayUS()): { label: string; recent: boolean } {
  if (!d) return { label: "Date TBA", recent: false };
  const ago = daysBetween(d, today);
  if (ago === 0) return { label: "Today", recent: true };
  if (ago === 1) return { label: "Yesterday", recent: true };
  if (ago > 1 && ago <= 6) return { label: `${ago} days ago`, recent: true };
  if (ago === 7) return { label: "7 days ago", recent: true };
  if (ago === -1) return { label: "Tomorrow", recent: false };
  return { label: fmtShort(d, today), recent: false };
}

/** How long ago an instant was, by US calendar days: "Today", "Yesterday", "3 days ago", "Nov 20". */
export function agoLabel(at: Date, now: Date = new Date()): string {
  return homeChip(usDay(at), usDay(now)).label;
}

/**
 * The poster chip for a movie at home: `homeChip`, except for older films (home date two or more calendar years back), which show
 * their release year ("2010", the theatrical year when it has one): a date like "Mar 3, 2010" tells nothing about a catalog title.
 */
export function homeChipLabel(home: string | null, theatrical: string | null, today: string = todayUS()): string {
  if (home && Number(home.slice(0, 4)) <= Number(today.slice(0, 4)) - 2) return (theatrical ?? home).slice(0, 4);
  return homeChip(home, today).label;
}

/**
 * The poster chip on the Theaters page: the US theatrical date. "Today", "Yesterday", "3 days ago" for the last week,
 * otherwise "Opened Nov 20"; a date still ahead reads "Opens Nov 29". `recent` = opened within the last 7 days.
 */
export function theatricalChip(d: string | null, today: string = todayUS()): { label: string; recent: boolean } {
  if (!d) return { label: "Date TBA", recent: false };
  const ago = daysBetween(d, today);
  if (ago < 0) return { label: ago === -1 ? "Opens tomorrow" : `Opens ${fmtShort(d, today)}`, recent: false };
  if (ago <= 7) return { label: homeChip(d, today).label, recent: true };
  return { label: `Opened ${fmtShort(d, today)}`, recent: false };
}

/** Release timeline: US theatrical date → home release date. */
export type Timeline =
  | { kind: "both"; theatrical: string; home: string; days: number }
  | { kind: "home-only"; home: string }
  /** Home date comes before / on the theatrical date (or equal): no gap to show. */
  | { kind: "same-day"; theatrical: string; home: string }
  | { kind: "none" };

export function releaseTimeline(theatrical: string | null, home: string | null): Timeline {
  if (!home) return { kind: "none" };
  if (!theatrical) return { kind: "home-only", home };
  const days = daysBetween(theatrical, home);
  if (days <= 0) return { kind: "same-day", theatrical, home };
  return { kind: "both", theatrical, home, days };
}

/**
 * The Release section as cells, always in the same order: In theaters, then At home. `note` sits under them ("123 days later").
 * Home-only releases have just the "At home" cell.
 */
export function releaseCells(t: Timeline): { cells: { label: string; date: string }[]; note: string | null } {
  switch (t.kind) {
    case "none":
      return { cells: [], note: null };
    case "home-only":
      return { cells: [{ label: "At home", date: t.home }], note: "Straight to streaming" };
    default: {
      const days = t.kind === "both" ? t.days : daysBetween(t.theatrical, t.home);
      const note = days > 0 ? `${days} ${days === 1 ? "day" : "days"} later` : days === 0 ? "Same day" : `${-days} ${days === -1 ? "day" : "days"} before theaters`;
      return { cells: [{ label: "In theaters", date: t.theatrical }, { label: "At home", date: t.home }], note };
    }
  }
}

export function fmtRuntime(min: number | null) {
  if (!min) return null;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

const nf = new Intl.NumberFormat("en-US");
/**
 * Full count with its noun: "44 reviews", "585,220 votes".
 * `bucketed`: the number is a lower bound (RT's audience count comes in buckets from 50 up), so it gets a "+".
 */
export function fmtCount(n: number | null, noun: string, bucketed = false) {
  if (n === null) return "";
  return `${nf.format(n)}${bucketed ? "+" : ""} ${noun}${n === 1 ? "" : "s"}`;
}

/** Short count for tight spots: exact under 1,000 ("44", "516"), then "2.2K", "28K", "608K", "1.2M". */
export function fmtCompact(n: number, bucketed = false) {
  const plus = bucketed ? "+" : "";
  if (n < 1000) return `${n}${plus}`;
  const [div, unit] = n < 1_000_000 ? [1000, "K"] : [1_000_000, "M"];
  const v = n / div;
  return `${v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v)}${unit}${plus}`;
}

/** RT reports audience counts as buckets (50, 100, 250, … 25,000) once there are 50+. */
export const audienceIsBucketed = (n: number | null) => n !== null && n >= 50;

/** "$1.2M" */
export const fmtUsd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(n);

/** "Spanish" from "es". */
export function langName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
