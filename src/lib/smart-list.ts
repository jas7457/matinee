/**
 * Smart lists (saved views with a page), the pure part: the one-line summary of a list's filters, the "new" rule and its date labels.
 * No I/O; the browser and the server share it.
 *
 * "New" = the title's arrival date is after the day the owner last looked (`seen_at`, US Eastern day). The arrival date is the one the page
 * sorts "Newest" by: the home date (At Home), the theatrical date (Theaters), the latest season's premiere (TV). Coming soon lists have none.
 */
import { usDay } from "./format";
import { lengthLabel, parseReleased, releasedLabel, WATCH_TYPES } from "./movie-filters";
import { SHOW_STATUSES } from "./show-filters";
import { SERVICES_MINE, type ViewScope } from "./view-params";
import { langName } from "./format";

/** The US day a smart list was last looked at ("YYYY-MM-DD"): titles that arrived after it are new. */
export const sinceDay = (seenAt: string): string => usDay(new Date(seenAt));

/** Is a title with this arrival date new for a list last seen on `since`? (No date = never new.) */
export const isNewArrival = (arrival: string | null | undefined, since: string | null | undefined): boolean => !!arrival && !!since && arrival > since;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Nov 15" for a "YYYY-MM-DD" day. */
export function shortDay(day: string): string {
  const [, m, d] = day.split("-");
  return `${MONTHS[Number(m) - 1] ?? ""} ${Number(d)}`;
}

export type SummaryNames = {
  genreName: (id: number) => string | undefined;
  serviceName: (key: string) => string | undefined;
};

const SCORE_NAMES = { rt: "Tomatometer", pop: "Popcornmeter", imdb: "IMDb" } as const;
const SORT_NAMES: Record<string, string> = {
  tomatometer: "best Tomatometer first",
  rt: "best Tomatometer first",
  popcornmeter: "best Popcornmeter first",
  imdb: "best IMDb first",
  title: "A–Z",
  popular: "most popular first",
  theatrical: "by theatrical date",
};

/** "Horror · Under 100 min · Tomatometer 60+": what a list filters, one line, for the menu and Library. */
export function summarizeView(params: Record<string, string>, scope: ViewScope, names: SummaryNames): string {
  const parts: string[] = [];
  if (params.when === "soon") parts.push("Coming soon");
  if (params.services === SERVICES_MINE) parts.push("My services");
  else if (params.services) {
    const ks = params.services.split(",").filter(Boolean);
    parts.push(ks.slice(0, 2).map((k) => names.serviceName(k) ?? k).join(", ") + (ks.length > 2 ? ` +${ks.length - 2}` : ""));
  }
  const genres = (params.genres ?? "").split(",").filter(Boolean).map(Number);
  if (genres.length) parts.push(genres.slice(0, 2).map((g) => names.genreName(g) ?? "Genre").join(", ") + (genres.length > 2 ? ` +${genres.length - 2}` : ""));
  if (params.status) parts.push(SHOW_STATUSES.find((s) => s.key === params.status)?.label ?? params.status);
  if (params.len && Number(params.len) > 0) parts.push(lengthLabel(Number(params.len)));
  for (const k of ["rt", "pop", "imdb"] as const) if (Number(params[k]) > 0) parts.push(`${SCORE_NAMES[k]} ${params[k]}+`);
  if (params.types) parts.push(params.types.split(",").map((t) => WATCH_TYPES.find((w) => w.key === t)?.label ?? t).join(", "));
  if (params.released && params.released !== "all" && scope !== "theaters" && params.when !== "soon") parts.push(releasedLabel(parseReleased(params.released)));
  const lang = params.lang;
  if (lang === "all") parts.push("Any language");
  else if (lang && lang !== "en") parts.push(lang.split(",").map(langName).join(", "));
  if (params.sort && params.sort !== "newest" && SORT_NAMES[params.sort]) parts.push(SORT_NAMES[params.sort]);
  return parts.length ? parts.join(" · ") : "Everything";
}

/** The smart list's page. */
export const smartListHref = (id: string) => `/v/${id}`;

export const SCOPE_LABEL: Record<ViewScope, string> = { home: "At home", theaters: "In theaters", tv: "TV" };
/** The browse page a scope lives on. */
export const SCOPE_PATH: Record<ViewScope, string> = { home: "/", theaters: "/theaters", tv: "/tv" };
