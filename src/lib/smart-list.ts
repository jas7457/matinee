/**
 * Smart lists (saved views with a page), the pure part: the one-line summary of a list's filters, the "new" rule and its date labels.
 * No I/O; the browser and the server share it.
 *
 * "New" = the title's arrival day is after the US Eastern day the owner last looked (`seen_at`). The arrival day is the later of the date the
 * page sorts "Newest" by and the day our sync first saw the title there: `greatest(home_release_date, first_seen_available)` (At Home),
 * `greatest(us_theatrical_date, in_theaters_since)` (Theaters), `greatest(latest_season_air_date, first_seen_available)` (TV). So a catalog
 * title that only now lands on a service (an old release date, a fresh first sighting) is new, and a film that opens today is new. Coming soon
 * lists have none. Days, not timestamps: the dates carry no time of day, so a title first seen on the day of the look is not new (a `>=`
 * would flag everything that arrived today right after "Mark as seen").
 */
import { usDay } from "./format";
import { isScoreSort } from "./hide-ratings";
import { lengthLabel, parseReleased, releasedLabel, WATCH_TYPES } from "./movie-filters";
import { SHOW_STATUSES } from "./show-filters";
import { SERVICES_MINE, type ViewScope } from "./view-params";
import { langName } from "./format";

/** The US day a smart list was last looked at ("YYYY-MM-DD"): titles that arrived after it are new. */
export const sinceDay = (seenAt: string): string => usDay(new Date(seenAt));

/** The later of two "YYYY-MM-DD" days (a missing one is ignored), as SQL `greatest` does: a title's arrival day. */
export const arrivalDay = (a: string | null | undefined, b: string | null | undefined): string | null => (a && b ? (a > b ? a : b) : (a ?? b ?? null));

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
  reviews: "most reviewed first",
  theatrical: "by theatrical date",
};

/** Does the list filter by a score (Tomatometer, Popcornmeter or IMDb minimum)? "Hide ratings" ignores those rules and says so on the list's page. */
export const hasScoreRules = (params: Record<string, string>): boolean => (["rt", "pop", "imdb"] as const).some((k) => Number(params[k]) > 0);

/** "Horror · Under 100 min · Tomatometer 60+": what a list filters, one line, for the menu and Library. `mineServices`: my saved services (comma list) when known. `hideRatings`: no score rules and no score sort in the line. */
export function summarizeView(params: Record<string, string>, scope: ViewScope, names: SummaryNames, mineServices?: string, hideRatings = false): string {
  const parts: string[] = [];
  if (params.when === "soon") parts.push("Coming soon");
  // `mineServices` = my saved services when known: a list that follows them while none are saved filters by no service at all.
  if (params.services === SERVICES_MINE) parts.push(mineServices === "" ? "All services" : "My services");
  else if (params.services) {
    const ks = params.services.split(",").filter(Boolean);
    parts.push(ks.slice(0, 2).map((k) => names.serviceName(k) ?? k).join(", ") + (ks.length > 2 ? ` +${ks.length - 2}` : ""));
  }
  const genres = (params.genres ?? "").split(",").filter(Boolean).map(Number);
  if (genres.length) parts.push(genres.slice(0, 2).map((g) => names.genreName(g) ?? "Genre").join(", ") + (genres.length > 2 ? ` +${genres.length - 2}` : ""));
  if (params.status) parts.push(SHOW_STATUSES.find((s) => s.key === params.status)?.label ?? params.status);
  if (params.len && Number(params.len) > 0) parts.push(lengthLabel(Number(params.len)));
  for (const k of ["rt", "pop", "imdb"] as const) if (!hideRatings && Number(params[k]) > 0) parts.push(`${SCORE_NAMES[k]} ${params[k]}+`);
  if (params.types) parts.push(params.types.split(",").map((t) => WATCH_TYPES.find((w) => w.key === t)?.label ?? t).join(", "));
  if (params.released && params.released !== "all" && scope !== "theaters" && params.when !== "soon") parts.push(releasedLabel(parseReleased(params.released)));
  const lang = params.lang;
  if (lang === "all") parts.push("Any language");
  else if (lang && lang !== "en") parts.push(lang.split(",").map(langName).join(", "));
  if (params.sort && params.sort !== "newest" && SORT_NAMES[params.sort] && !(hideRatings && isScoreSort(params.sort))) parts.push(SORT_NAMES[params.sort]);
  return parts.length ? parts.join(" · ") : "Everything";
}

/** The grid's heading on a smart list's page (the browse page it belongs to, and its Coming soon / sort flavour). */
export function smartListHeading(scope: ViewScope, soon: boolean, sort: string): string {
  const newest = sort === "newest";
  if (!soon) return scope === "tv" ? "All streaming" : scope === "theaters" ? "In theaters" : "All at home";
  const first = scope === "tv" ? "Premiering soon" : scope === "theaters" ? "Opening soon" : "Arriving soon";
  return newest ? first : sort === "popular" ? "Most anticipated" : "Coming soon";
}

/** The smart list's page. */
export const smartListHref = (id: string) => `/v/${id}`;

export const SCOPE_LABEL: Record<ViewScope, string> = { home: "At home", theaters: "In theaters", tv: "TV" };
/** The browse page a scope lives on. */
export const SCOPE_PATH: Record<ViewScope, string> = { home: "/", theaters: "/theaters", tv: "/tv" };
