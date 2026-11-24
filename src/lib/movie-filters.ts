/** Filter/sort state for the Home page. Shared by server and client (no server-only imports). */

export const SORTS = [
  { key: "newest", label: "Newest at home" },
  { key: "theatrical", label: "Theatrical date" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "title", label: "Title A–Z" },
] as const;

/** The Theaters page: `newest` there means newest US theatrical date. Same keys where they mean the same thing. */
export const THEATER_SORTS = [
  { key: "newest", label: "Newest in theaters" },
  { key: "tomatometer", label: "Tomatometer" },
  { key: "popcornmeter", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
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
export const sortsFor = (scope: Scope, when: When = "now"): readonly { key: SortKey; label: string }[] =>
  when === "soon" ? SOON_SORTS : scope === "theaters" ? THEATER_SORTS : SORTS;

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
 * 2000 (`SYNC_CONFIG.listFrom`); the default shows "2025 and later", the new releases the site is about. URL value `from-to`
 * ("2025-", "2000-", "2000-2010", "2015" = one year); `released` is a pref (defaults never leak into the URL).
 */
export const RELEASED_MIN_YEAR = 2000;
export const RELEASED_MAX_YEAR = 2100;
export const DEFAULT_RELEASED_FROM = 2025;
export const BUILTIN_RELEASED = `${DEFAULT_RELEASED_FROM}-`;
export type ReleasedRange = { from: number; to: number | null };

const clampYear = (n: number) => Math.min(RELEASED_MAX_YEAR, Math.max(RELEASED_MIN_YEAR, n));

/** A `released` value → a year range. Anything missing or malformed is the built-in default (2025 and later). */
export function parseReleased(v: string | undefined | null): ReleasedRange {
  const s = (v ?? "").trim();
  const dflt: ReleasedRange = { from: DEFAULT_RELEASED_FROM, to: null };
  if (!s) return dflt;
  let m = /^(\d{4})$/.exec(s);
  if (m) return { from: clampYear(Number(m[1])), to: clampYear(Number(m[1])) };
  m = /^(\d{4})?-(\d{4})?$/.exec(s);
  if (!m) return dflt;
  const from = m[1] ? clampYear(Number(m[1])) : RELEASED_MIN_YEAR;
  // An end at the far limit is no end.
  const to = m[2] && clampYear(Number(m[2])) < RELEASED_MAX_YEAR ? clampYear(Number(m[2])) : null;
  return to !== null && to < from ? { from: to, to: from } : { from, to };
}

/** The canonical URL / stored value of a range: "2025-", "2000-2010", "2015". */
export function formatReleased(r: ReleasedRange): string {
  return r.to === null ? `${r.from}-` : r.from === r.to ? String(r.from) : `${r.from}-${r.to}`;
}

/** Same range? (so "2025-" and " 2025-" and "2025-2100" don't count as different) */
export function sameReleased(a: string | undefined | null, b: string | undefined | null): boolean {
  const x = parseReleased(a);
  const y = parseReleased(b);
  return x.from === y.from && (x.to ?? RELEASED_MAX_YEAR) === (y.to ?? RELEASED_MAX_YEAR);
}

/** The presets of the Released pill, relative to `thisYear` ("Last 5 years" = this year and the 4 before it). */
export function releasedPresets(thisYear: number): { key: string; label: string; value: string }[] {
  return [
    { key: "new", label: "2025 and later", value: BUILTIN_RELEASED },
    { key: "5y", label: "Last 5 years", value: `${thisYear - 4}-` },
    { key: "all", label: "Since 2000", value: `${RELEASED_MIN_YEAR}-` },
  ];
}

/** The pill's text for a range: a preset's name, else "2000–2010" / "2015" / "2018 and later". */
export function releasedLabel(r: ReleasedRange, thisYear: number): string {
  const preset = releasedPresets(thisYear).find((p) => sameReleased(p.value, formatReleased(r)));
  if (preset) return preset.key === "new" ? "2025 & later" : preset.label;
  if (r.to === null) return `${r.from} & later`;
  if (r.from === r.to) return String(r.from);
  return `${r.from}–${r.to}`;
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
  /** Released: first US release year, from (inclusive) … to (inclusive, null = no end). At Home → Now only. */
  releasedFrom: number;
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
};

export const DEFAULT_FILTERS: MovieFilters = {
  services: [],
  types: [],
  genres: [],
  languages: [...DEFAULT_LANGUAGES],
  releasedFrom: DEFAULT_RELEASED_FROM,
  releasedTo: null,
  maxLen: null,
  minRt: null,
  minPop: null,
  minImdb: null,
  ...DEFAULT_THRESHOLDS,
  sort: "newest",
  when: "now",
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

export function parseFilters(raw: RawParams, scope: Scope = "home"): MovieFilters {
  const sort = first(raw.sort);
  const when: When = first(raw.when) === "soon" ? "soon" : "now";
  const typeKeys = WATCH_TYPES.map((t) => t.key as string);
  const released = parseReleased(first(raw.released));
  return {
    services: csv(raw.services).slice(0, 50),
    types: csv(raw.types).filter((t): t is WatchType => typeKeys.includes(t)),
    genres: csv(raw.genres)
      .map(Number)
      .filter((n) => Number.isInteger(n))
      .slice(0, 30),
    languages: parseLanguages(raw.lang),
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
  };
}

function parseLanguages(v: string | string[] | undefined): string[] {
  const s = first(v);
  if (s === undefined) return [...DEFAULT_LANGUAGES];
  if (s === ALL_LANGUAGES || s === "") return [];
  const codes = csv(s).filter((c) => /^[a-z]{2,3}$/.test(c)).slice(0, 30);
  return codes.length ? codes : [...DEFAULT_LANGUAGES];
}
