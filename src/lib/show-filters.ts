/** Filter/sort state for the TV pages (Streaming → Now / Coming soon). Shared by server and client (no server-only imports). Mirrors movie-filters.ts. */
import { todayUS } from "./format";
import { allowedSorts } from "./hide-ratings";
import {
  ALL_LANGUAGES,
  DEFAULT_LANGUAGES,
  DEFAULT_THRESHOLDS,
  FILTER_KEYS,
  formatReleased,
  parseLen,
  parseReleased,
  resolveReleased,
  WATCH_TYPES,
  type MovieFilters,
  type RawParams,
  type When,
  type WatchType,
} from "./movie-filters";

/** Now: newest season first (default), by score, by number of reviews, A–Z, or TMDB popularity. */
export const SHOW_SORTS = [
  { key: "newest", label: "Newest" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "reviews", label: "Most reviewed" },
  { key: "title", label: "Title A–Z" },
  { key: "popular", label: "Most popular" },
] as const;

/** Coming soon: soonest first (default key `newest`), most anticipated (popularity), or by score. */
export const SHOW_SOON_SORTS = [
  { key: "newest", label: "Soonest" },
  { key: "popular", label: "Most anticipated" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "title", label: "Title A–Z" },
] as const;

export type ShowSortKey = (typeof SHOW_SORTS)[number]["key"];
export const showSortsFor = (when: When = "now", hideRatings = false): readonly { key: ShowSortKey; label: string }[] =>
  allowedSorts<{ key: ShowSortKey; label: string }>(when === "soon" ? SHOW_SOON_SORTS : SHOW_SORTS, hideRatings);

/** "Status": still going (returning series, in production, planned, pilot) or finished (ended, canceled). Choosing both = any. */
export const SHOW_STATUSES = [
  { key: "returning", label: "Returning" },
  { key: "ended", label: "Ended" },
] as const;
export type ShowStatus = (typeof SHOW_STATUSES)[number]["key"];
/** TMDB statuses behind each choice. */
export const RETURNING_STATUSES = ["Returning Series", "In Production", "Planned", "Pilot"] as const;
export const ENDED_STATUSES = ["Ended", "Canceled"] as const;

/** Episode-length presets for "Length" (maximum typical episode runtime). Same `len` URL key and limits as movies (`parseLen`). */
export const SHOW_LENGTH_PRESETS = [30, 45, 60] as const;

export type ShowFilters = Omit<MovieFilters, "sort"> & {
  sort: ShowSortKey;
  /** Empty = any status. */
  status: ShowStatus[];
};

export const DEFAULT_SHOW_FILTERS: ShowFilters = {
  services: [],
  types: [],
  genres: [],
  languages: [...DEFAULT_LANGUAGES],
  released: "all",
  releasedFrom: null,
  releasedTo: null,
  maxLen: null,
  minRt: null,
  minPop: null,
  minImdb: null,
  ...DEFAULT_THRESHOLDS,
  sort: "newest",
  when: "now",
  status: [],
  hideRatings: false,
};

/** Every URL key the TV filter bar understands: the movie keys (same meaning) plus `status`. `when` (Now / Coming soon) is the page's view, not a filter. */
export const SHOW_FILTER_KEYS = [...FILTER_KEYS, "status"] as const;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const csv = (v: string | string[] | undefined): string[] => {
  const s = first(v);
  return s ? s.split(",").map((x) => x.trim()).filter(Boolean) : [];
};
function num(v: string | string[] | undefined, min: number, max: number): number | null {
  const s = first(v);
  if (s === undefined || s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 10) / 10)) : null;
}
function parseLanguages(v: string | string[] | undefined): string[] {
  const s = first(v);
  if (s === undefined) return [...DEFAULT_LANGUAGES];
  if (s === ALL_LANGUAGES || s === "") return [];
  const codes = csv(s).filter((c) => /^[a-z]{2,3}$/.test(c)).slice(0, 30);
  return codes.length ? codes : [...DEFAULT_LANGUAGES];
}

/** Defensive parse of the URL (or defaults): unknown or malformed values fall back to the defaults. `released` is the first-air year here. */
export function parseShowFilters(raw: RawParams, thisYear: number = Number(todayUS().slice(0, 4))): ShowFilters {
  const sort = first(raw.sort);
  const when: When = first(raw.when) === "soon" ? "soon" : "now";
  const typeKeys = WATCH_TYPES.map((t) => t.key as string);
  const spec = parseReleased(first(raw.released));
  const released = resolveReleased(spec, thisYear);
  const statuses = csv(raw.status).filter((s): s is ShowStatus => SHOW_STATUSES.some((x) => x.key === s));
  return {
    services: csv(raw.services).slice(0, 50),
    types: csv(raw.types).filter((t): t is WatchType => typeKeys.includes(t)),
    genres: csv(raw.genres).map(Number).filter((n) => Number.isInteger(n)).slice(0, 30),
    languages: parseLanguages(raw.lang),
    released: formatReleased(spec),
    releasedFrom: released.from,
    releasedTo: released.to,
    maxLen: parseLen(first(raw.len)),
    minRt: num(raw.rt, 0, 100),
    minPop: num(raw.pop, 0, 100),
    minImdb: num(raw.imdb, 0, 10),
    minCritics: num(raw.critics, 0, 100000) ?? DEFAULT_THRESHOLDS.minCritics,
    minAudience: num(raw.audience, 0, 10000000) ?? DEFAULT_THRESHOLDS.minAudience,
    minVotes: num(raw.votes, 0, 10000000) ?? DEFAULT_THRESHOLDS.minVotes,
    sort: showSortsFor(when).some((s) => s.key === sort) ? (sort as ShowSortKey) : "newest",
    when,
    status: [...new Set(statuses)],
    hideRatings: false,
  };
}
