/** Filter/sort state for the Home page. Shared by server and client (no server-only imports). */
import { todayUS } from "./format";
import { allowedSorts, isScoreSort } from "./hide-ratings";

export const SORTS = [
  { key: "newest", label: "Newest at home" },
  { key: "theatrical", label: "Theatrical date" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "reviews", label: "Most reviewed" },
  { key: "title", label: "Title A–Z" },
] as const;

/** The Theaters page: `newest` there means newest US theatrical date. Same keys where they mean the same thing. */
export const THEATER_SORTS = [
  { key: "newest", label: "Newest in theaters" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "reviews", label: "Most reviewed" },
  { key: "title", label: "Title A–Z" },
  { key: "popular", label: "Most popular" },
] as const;
/** "Coming soon" on either page: soonest first (the default key `newest`), by TMDB popularity ("Most anticipated"), or by score (early press / festival scores). */
export const SOON_SORTS = [
  { key: "newest", label: "Soonest" },
  { key: "popular", label: "Most anticipated" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "title", label: "Title A–Z" },
] as const;
export type SortKey = (typeof SORTS)[number]["key"] | (typeof THEATER_SORTS)[number]["key"] | (typeof SOON_SORTS)[number]["key"];

/** Which page's list: "home" (At Home) or "theaters" (In Theaters). */
export type Scope = "home" | "theaters";
export const sortsFor = (scope: Scope, when: When = "now", hideRatings = false): readonly { key: SortKey; label: string }[] =>
  allowedSorts<{ key: SortKey; label: string }>(when === "soon" ? SOON_SORTS : scope === "theaters" ? THEATER_SORTS : SORTS, hideRatings);

/** Each page has two views of the same list: "now" (what's out) and "soon" (announced, not out yet). Only `soon` is ever written to the URL (`?when=soon`). */
export type When = "now" | "soon";
export const WHEN_OPTIONS: { key: When; label: string }[] = [
  { key: "now", label: "Now" },
  { key: "soon", label: "Coming soon" },
];

export const WATCH_TYPES = [
  { key: "subscription", label: "Subscription" },
  { key: "free", label: "Free" },
  { key: "rent", label: "Rent" },
  { key: "buy", label: "Buy" },
] as const;
export type WatchType = (typeof WATCH_TYPES)[number]["key"];

/** Original language filter. No `lang` param = English only; `lang=all` = any language. */
export const DEFAULT_LANGUAGES = ["en"] as const;
export const ALL_LANGUAGES = "all";

/**
 * "Released" (At Home → Now only): the YEAR of a movie's first US release (theatrical, digital or physical). The catalog reaches back to
 * 2000 (`SYNC_CONFIG.listFrom`). The default is **any year** (the whole catalog; "Newest" still leads with what just arrived).
 * URL / stored value (a "spec"): `all` (any year), `this-year`, `last-5`, or a custom range `from-to` ("2025-", "2000-2010",
 * "2015" = one year). The presets are stored AS presets, never as frozen years, so "This year" rolls over on Jan 1 (resolved at
 * request time, `resolveReleased`). `released` is a pref (defaults never leak into the URL).
 */
export const RELEASED_MIN_YEAR = 2000;
export const RELEASED_MAX_YEAR = 2100;
/** The default Released spec for everybody who hasn't chosen one: a ONE-LINE change ("all", "this-year", "last-5", "2025-"). */
export const DEFAULT_RELEASED = "all";
export const BUILTIN_RELEASED = DEFAULT_RELEASED;

export type ReleasedSpec = { kind: "all" } | { kind: "this-year" } | { kind: "last-5" } | { kind: "range"; from: number; to: number | null };
/** A resolved range of years (`from` inclusive, `to` inclusive, null = no end). Both null = any year. */
export type ReleasedRange = { from: number | null; to: number | null };

const clampYear = (n: number) => Math.min(RELEASED_MAX_YEAR, Math.max(RELEASED_MIN_YEAR, n));
const ANY: ReleasedSpec = { kind: "all" };

function parseSpec(s: string): ReleasedSpec | null {
  if (s === "all") return ANY;
  if (s === "this-year") return { kind: "this-year" };
  if (s === "last-5") return { kind: "last-5" };
  let m = /^(\d{4})$/.exec(s);
  if (m) return { kind: "range", from: clampYear(Number(m[1])), to: clampYear(Number(m[1])) };
  m = /^(\d{4})?-(\d{4})?$/.exec(s);
  if (!m) return null;
  const from = m[1] ? clampYear(Number(m[1])) : RELEASED_MIN_YEAR;
  // An end at the far limit is no end.
  const to = m[2] && clampYear(Number(m[2])) < RELEASED_MAX_YEAR ? clampYear(Number(m[2])) : null;
  return to !== null && to < from ? { kind: "range", from: to, to: from } : { kind: "range", from, to };
}

/** A `released` value → a spec. Missing or malformed = the default. */
export function parseReleased(v: string | undefined | null): ReleasedSpec {
  return parseSpec((v ?? "").trim()) ?? parseSpec(DEFAULT_RELEASED) ?? ANY;
}

/** The canonical URL / stored value of a spec: "all", "this-year", "last-5", "2000-2010", "2015", "2025-". */
export function formatReleased(r: ReleasedSpec): string {
  if (r.kind !== "range") return r.kind;
  return r.to === null ? `${r.from}-` : r.from === r.to ? String(r.from) : `${r.from}-${r.to}`;
}

/** Same choice? (so "2025-" and " 2025-" and "2025-2100" don't count as different) */
export function sameReleased(a: string | undefined | null, b: string | undefined | null): boolean {
  return formatReleased(parseReleased(a)) === formatReleased(parseReleased(b));
}

/** The years a spec means in `thisYear` ("Last 5 years" = this year and the 4 before it, through now). */
export function resolveReleased(r: ReleasedSpec, thisYear: number): ReleasedRange {
  if (r.kind === "all") return { from: null, to: null };
  if (r.kind === "this-year") return { from: thisYear, to: thisYear };
  if (r.kind === "last-5") return { from: thisYear - 4, to: null };
  return { from: r.from, to: r.to };
}

/** The presets of the Released pill (besides "Any year" and the custom range), with the years they mean right now. */
export function releasedPresets(thisYear: number): { key: "this-year" | "last-5"; label: string; value: string; hint: string }[] {
  return [
    { key: "this-year", label: "This year", value: "this-year", hint: String(thisYear) },
    { key: "last-5", label: "Last 5 years", value: "last-5", hint: `${thisYear - 4}–${thisYear}` },
  ];
}

/** The pill's text: "Any year", "This year", "Last 5 years", else "2000–2010" / "2015" / "2018 & later". */
export function releasedLabel(r: ReleasedSpec): string {
  if (r.kind === "all") return "Any year";
  if (r.kind === "this-year") return "This year";
  if (r.kind === "last-5") return "Last 5 years";
  if (r.to === null) return `${r.from} & later`;
  return r.from === r.to ? String(r.from) : `${r.from}–${r.to}`;
}

/**
 * "Length": a maximum runtime in minutes ("if I only have 1h 45"), on every page and in both views. URL `len=105`. Situational, so
 * it is never a default (URL and saved views only). A movie with an unknown runtime shows when no length is set and is left out when one is.
 */
export const LEN_MIN = 30;
export const LEN_MAX = 600;
export const LENGTH_PRESETS = [90, 105, 120, 150] as const;

/** `len` → max minutes, or null (no limit) for anything that isn't a whole number of minutes in range. */
export function parseLen(v: string | undefined | null): number | null {
  const s = (v ?? "").trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= LEN_MIN && n <= LEN_MAX ? n : null;
}

/** "Under 90 min", "Under 1h 45", "Under 2h". */
export function lengthLabel(max: number): string {
  if (max <= 90) return `Under ${max} min`;
  const h = Math.floor(max / 60);
  const m = max % 60;
  return m ? `Under ${h}h ${m}` : `Under ${h}h`;
}

export const DEFAULT_THRESHOLDS = { minCritics: 20, minAudience: 500, minVotes: 1000 } as const;

export type MovieFilters = {
  services: string[];
  types: WatchType[];
  genres: number[];
  /** ISO 639-1 codes; empty = any language. */
  languages: string[];
  /** Length: longest runtime in minutes; null = any length. */
  maxLen: number | null;
  /** Released: the spec as written ("all", "this-year", "last-5", "2000-2010"), and the years it means now (from / to inclusive, null = open). At Home → Now only. */
  released: string;
  releasedFrom: number | null;
  releasedTo: number | null;
  minRt: number | null;
  minPop: number | null;
  minImdb: number | null;
  minCritics: number;
  minAudience: number;
  minVotes: number;
  sort: SortKey;
  /** Which view: what's out now (default) or coming soon. */
  when: When;
  /** Spoiler-free: no scores in the results (`applyHideRatings` also drops the score filters and score sorts). */
  hideRatings: boolean;
};

/**
 * The filters of a spoiler-free user ("Hide ratings"): the Score filters are ignored (the URL or a saved default / smart list may still
 * hold them), a score sort falls back to the default sort, and `hideRatings` tells the query layer to leave every score out of the cards.
 * Everything else is untouched. Identity for everybody else.
 */
export function applyHideRatings<F extends Pick<MovieFilters, "minRt" | "minPop" | "minImdb" | "hideRatings"> & { sort: string }>(f: F, hide: boolean): F {
  if (!hide) return f;
  return { ...f, minRt: null, minPop: null, minImdb: null, hideRatings: true, sort: isScoreSort(f.sort) ? "newest" : f.sort };
}

export const DEFAULT_FILTERS: MovieFilters = {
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
  hideRatings: false,
};

/** Plain-object view of search params (Next's `searchParams` or `Object.fromEntries(URLSearchParams)`). */
export type RawParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function csv(v: string | string[] | undefined): string[] {
  const s = first(v);
  return s ? s.split(",").map((x) => x.trim()).filter(Boolean) : [];
}

function num(v: string | string[] | undefined, min: number, max: number): number | null {
  const s = first(v);
  if (s === undefined || s === "") return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
}

/** Defensive parse: unknown or malformed values fall back to defaults. */
/** Every URL key the filter bar understands (anything else in the URL, e.g. ?utm_source, is not a filter). `when` is the page's view (Now / Coming soon), not a filter. */
export const FILTER_KEYS = ["services", "types", "genres", "lang", "released", "len", "rt", "pop", "imdb", "critics", "audience", "votes", "sort"] as const;

export function parseFilters(raw: RawParams, scope: Scope = "home", thisYear: number = Number(todayUS().slice(0, 4))): MovieFilters {
  const sort = first(raw.sort);
  const when: When = first(raw.when) === "soon" ? "soon" : "now";
  const typeKeys = WATCH_TYPES.map((t) => t.key as string);
  const spec = parseReleased(first(raw.released));
  const released = resolveReleased(spec, thisYear);
  return {
    services: csv(raw.services).slice(0, 50),
    types: csv(raw.types).filter((t): t is WatchType => typeKeys.includes(t)),
    genres: csv(raw.genres)
      .map(Number)
      .filter((n) => Number.isInteger(n))
      .slice(0, 30),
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
    sort: sortsFor(scope, when).some((s) => s.key === sort) ? (sort as SortKey) : "newest",
    when,
    hideRatings: false,
  };
}

function parseLanguages(v: string | string[] | undefined): string[] {
  const s = first(v);
  if (s === undefined) return [...DEFAULT_LANGUAGES];
  if (s === ALL_LANGUAGES || s === "") return [];
  const codes = csv(s).filter((c) => /^[a-z]{2,3}$/.test(c)).slice(0, 30);
  return codes.length ? codes : [...DEFAULT_LANGUAGES];
}
