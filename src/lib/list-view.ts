/**
 * Sorting, filtering and searching inside one list (pure: the page and the tests use it). The list's items are loaded once (at most
 * 1,000) and narrowed here, so every control works on exactly the movies of the list. URL params (a link keeps the view):
 * `sort`, `q`, `genres` (names, comma separated), `mine=1` (on my services), `released` (the Released spec of the filter bar),
 * `len` (max minutes), `watched=1|0`, `view=list`, `n` (how many to show).
 */
import { allowedSorts } from "./hide-ratings";
import { lengthLabel, parseLen, parseReleased, releasedLabel, resolveReleased } from "./movie-filters";
import type { MovieItem } from "./movies-query";
import { cleanLine } from "./validation";

export const LIST_SORTS = [
  { key: "list", label: "List order" },
  { key: "added", label: "Date added" },
  { key: "rt", label: "Tomatometer" },
  { key: "pop", label: "Popcornmeter" },
  { key: "imdb", label: "IMDb rating" },
  { key: "newest", label: "Newest release" },
  { key: "short", label: "Shortest" },
  { key: "long", label: "Longest" },
  { key: "title", label: "Title A–Z" },
] as const;
export type ListSortKey = (typeof LIST_SORTS)[number]["key"];
export type WatchedFilter = "any" | "watched" | "unwatched";

export const LIST_PAGE = 60;
export const LIST_MAX_SHOWN = 1000;

export type ListViewParams = {
  sort: ListSortKey;
  q: string;
  genres: string[];
  mine: boolean;
  /** A Released spec ("all", "this-year", "last-5", "2000-2010"…), canonical via parseReleased. */
  released: string;
  len: number | null;
  watched: WatchedFilter;
  view: "grid" | "list";
  n: number;
};

export const DEFAULT_LIST_PARAMS: ListViewParams = { sort: "list", q: "", genres: [], mine: false, released: "all", len: null, watched: "any", view: "grid", n: LIST_PAGE };

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Anything from the URL → valid params (junk falls back to the default; nothing here can throw). */
export function parseListParams(raw: Raw, hideRatings = false): ListViewParams {
  // "Hide ratings": a score sort in the URL falls back to the list's own order.
  const sort = allowedSorts(LIST_SORTS, hideRatings).find((s) => s.key === one(raw.sort))?.key ?? "list";
  const genres = [...new Set(one(raw.genres).split(",").map((g) => cleanLine(g).slice(0, 40)).filter(Boolean))].slice(0, 20);
  const watched = one(raw.watched) === "1" ? "watched" : one(raw.watched) === "0" ? "unwatched" : "any";
  const n = Math.floor(Number(one(raw.n)));
  const rel = one(raw.released);
  return {
    sort,
    q: cleanLine(one(raw.q)).slice(0, 80),
    genres,
    mine: one(raw.mine) === "1",
    released: rel && rel !== "all" ? formatSpec(rel) : "all",
    len: parseLen(one(raw.len)),
    watched,
    view: one(raw.view) === "list" ? "list" : "grid",
    n: Number.isFinite(n) && n > 0 ? Math.min(LIST_MAX_SHOWN, Math.max(LIST_PAGE, n)) : LIST_PAGE,
  };
}

export function formatSpec(v: string): string {
  const spec = parseReleased(v);
  return spec.kind === "all" ? "all" : spec.kind === "range" ? (spec.to === null ? `${spec.from}-` : spec.from === spec.to ? String(spec.from) : `${spec.from}-${spec.to}`) : spec.kind;
}

/** The URL query for params (only what differs from the default). */
export function listQuery(p: ListViewParams): string {
  const u = new URLSearchParams();
  if (p.sort !== "list") u.set("sort", p.sort);
  if (p.q) u.set("q", p.q);
  if (p.genres.length) u.set("genres", p.genres.join(","));
  if (p.mine) u.set("mine", "1");
  if (p.released !== "all") u.set("released", p.released);
  if (p.len !== null) u.set("len", String(p.len));
  if (p.watched !== "any") u.set("watched", p.watched === "watched" ? "1" : "0");
  if (p.view === "list") u.set("view", "list");
  if (p.n > LIST_PAGE) u.set("n", String(p.n));
  return u.toString();
}

/** Filters (not sort / view / n) that narrow the list: for "Reset" and the empty state. */
export function filtersActive(p: ListViewParams): boolean {
  return !!p.q || p.genres.length > 0 || p.mine || p.released !== "all" || p.len !== null || p.watched !== "any";
}

export const releasedText = (p: ListViewParams) => releasedLabel(parseReleased(p.released));
export const lenText = (p: ListViewParams) => (p.len === null ? "Any length" : lengthLabel(p.len));

/** Lowercase, accents and punctuation folded, for search ("amelie" finds "Amélie"). */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export type ViewEntry = {
  tmdbId: number;
  /** Title key (minus the id for a TV show); `watched` holds keys. Missing: the movie's id. */
  key?: number;
  position: number;
  addedAt: Date | string;
  note: string | null;
  firstReleaseDate: string | null;
  sortTitle: string;
  movie: MovieItem;
};
export type ViewCtx = { myServices: string[]; watched: ReadonlySet<number>; thisYear: number };

const score = (s: { value: number | null; faded: boolean }) => (s.value !== null && !s.faded ? s.value : null);
const time = (d: Date | string) => new Date(d).getTime();

/** Whether one entry passes the filters. */
export function matches(e: ViewEntry, p: ListViewParams, ctx: ViewCtx): boolean {
  if (p.q) {
    const hay = fold(`${e.movie.title} ${e.note ?? ""}`);
    if (!fold(p.q).split(" ").every((t) => hay.includes(t))) return false;
  }
  if (p.genres.length && !e.movie.genres.some((g) => p.genres.includes(g))) return false;
  if (p.mine && !(ctx.myServices.length > 0 && e.movie.where.some((g) => g.services.some((s) => ctx.myServices.includes(s.key))))) return false;
  if (p.released !== "all") {
    const r = resolveReleased(parseReleased(p.released), ctx.thisYear);
    const y = e.firstReleaseDate ? Number(e.firstReleaseDate.slice(0, 4)) : null;
    if (y === null || (r.from !== null && y < r.from) || (r.to !== null && y > r.to)) return false;
  }
  if (p.len !== null && !(e.movie.runtime !== null && e.movie.runtime <= p.len)) return false;
  if (p.watched !== "any" && ctx.watched.has(e.key ?? e.tmdbId) !== (p.watched === "watched")) return false;
  return true;
}

function compare(sort: ListSortKey): (a: ViewEntry, b: ViewEntry) => number {
  const byList = (a: ViewEntry, b: ViewEntry) => a.position - b.position || time(a.addedAt) - time(b.addedAt) || a.tmdbId - b.tmdbId;
  // Descending by a nullable number: missing values last, ties keep list order.
  const desc = (f: (e: ViewEntry) => number | null) => (a: ViewEntry, b: ViewEntry) => {
    const x = f(a);
    const y = f(b);
    if (x === null && y === null) return byList(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x || byList(a, b);
  };
  const asc = (f: (e: ViewEntry) => number | null) => desc((e) => {
    const v = f(e);
    return v === null ? null : -v;
  });
  switch (sort) {
    case "added":
      return (a, b) => time(b.addedAt) - time(a.addedAt) || byList(a, b);
    case "rt":
      return desc((e) => score(e.movie.tomatometer));
    case "pop":
      return desc((e) => score(e.movie.popcornmeter));
    case "imdb":
      return desc((e) => score(e.movie.imdb));
    case "newest":
      return desc((e) => (e.firstReleaseDate ? time(e.firstReleaseDate) : null));
    case "short":
      return asc((e) => e.movie.runtime);
    case "long":
      return desc((e) => e.movie.runtime);
    case "title":
      return (a, b) => (a.sortTitle || a.movie.title.toLowerCase()).localeCompare(b.sortTitle || b.movie.title.toLowerCase()) || byList(a, b);
    default:
      return byList;
  }
}

/** The entries that pass the filters, in the chosen order. Input order doesn't matter (list order = position, then date added). */
export function applyListView<T extends ViewEntry>(entries: readonly T[], p: ListViewParams, ctx: ViewCtx): T[] {
  return entries.filter((e) => matches(e, p, ctx)).sort(compare(p.sort));
}

/** Rank (1-based) of each movie in list order, over the WHOLE list (filters never change a movie's rank). */
export function ranksOf(entries: readonly Pick<ViewEntry, "tmdbId" | "key" | "position" | "addedAt">[]): Map<number, number> {
  const sorted = [...entries].sort((a, b) => a.position - b.position || time(a.addedAt) - time(b.addedAt) || a.tmdbId - b.tmdbId);
  return new Map(sorted.map((e, i) => [e.key ?? e.tmdbId, i + 1]));
}

/** Genres present on the list, with how many movies have each (most first), for the Genre filter. */
export function genreCounts(entries: readonly Pick<ViewEntry, "movie">[]): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const e of entries) for (const g of e.movie.genres) m.set(g, (m.get(g) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** What a list holds, for counts: "movies", "shows", or "titles" when both (or nothing yet: "movies"). */
export function listUnit(entries: readonly { mediaType?: string }[]): "movies" | "shows" | "titles" {
  const tv = entries.filter((e) => e.mediaType === "tv").length;
  return tv === 0 ? "movies" : tv === entries.length ? "shows" : "titles";
}
/** "1 movie" / "3 shows" / "5 titles" (a single title is "1 title"). */
export const unitLabel = (n: number, unit: "movies" | "shows" | "titles") => (n === 1 ? unit.slice(0, -1) : unit);
