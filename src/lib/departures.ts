/**
 * Copy for "leaving soon" notifications (`departure_soon`), shared by the bell and web push. Pure (no server imports): the page and the tests use it too.
 * The notification row stores only ids, our service key and the date; the title and the service's name are looked up when it is rendered.
 */
import { daysBetween, todayUS } from "./format";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const UNKNOWN_TITLE = "A title on your list";

/** "Fri, Dec 12" (with the year when it isn't `today`'s year). */
export function fmtLeaveDate(d: string, today: string = todayUS()): string {
  const [y, m, day] = d.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  return `${wd}, ${MONTHS[m - 1]} ${day}${y !== Number(today.slice(0, 4)) ? `, ${y}` : ""}`;
}

/** A service key as a name when we hold no name for it: "prime-video" → "Prime Video". */
export function serviceLabel(key: string, name?: string | null): string {
  if (name) return name;
  return key.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || key;
}

/** The bell line without the title: "leaves Netflix Fri, Dec 12" ("left …" once the day has passed). */
export function departureWhen(p: { serviceName: string; date: string }, today: string = todayUS()): string {
  return `${daysBetween(today, p.date) < 0 ? "left" : "leaves"} ${p.serviceName} ${fmtLeaveDate(p.date, today)}`;
}

/** [title, rest]: the page bolds the title ("**Heat** leaves Netflix Fri, Dec 12."). */
export function departureParts(p: { title: string | null; serviceName: string; date: string }, today?: string): [string, string] {
  return [p.title ?? UNKNOWN_TITLE, ` ${departureWhen(p, today)}.`];
}

/** Push body: "Leaves Netflix Fri, Dec 12." */
export function departurePushBody(p: { serviceName: string; date: string }, today?: string): string {
  const w = departureWhen(p, today);
  return `${w[0].toUpperCase()}${w.slice(1)}.`;
}

/** Where the notification leads. */
export function departureHref(mediaType: "movie" | "tv", tmdbId: number | null): string {
  return tmdbId ? `/${mediaType === "tv" ? "tv" : "movie"}/${tmdbId}` : "/";
}
