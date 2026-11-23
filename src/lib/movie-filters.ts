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

export const DEFAULT_THRESHOLDS = { minCritics: 20, minAudience: 500, minVotes: 1000 } as const;

export type MovieFilters = {
  services: string[];
  types: WatchType[];
  genres: number[];
  /** ISO 639-1 codes; empty = any language. */
  languages: string[];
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
export const FILTER_KEYS = ["services", "types", "genres", "lang", "rt", "pop", "imdb", "critics", "audience", "votes", "sort"] as const;

export function parseFilters(raw: RawParams, scope: Scope = "home"): MovieFilters {
  const sort = first(raw.sort);
  const when: When = first(raw.when) === "soon" ? "soon" : "now";
  const typeKeys = WATCH_TYPES.map((t) => t.key as string);
  return {
    services: csv(raw.services).slice(0, 50),
    types: csv(raw.types).filter((t): t is WatchType => typeKeys.includes(t)),
    genres: csv(raw.genres)
      .map(Number)
      .filter((n) => Number.isInteger(n))
      .slice(0, 30),
    languages: parseLanguages(raw.lang),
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
