/**
 * The activity browser's model (pure, no server imports: the pages, the toolbar and the tests all use it): ONE set of filters, sorts and
 * URLs for anybody's titles, mine in the Library and a friend's on their profile. `loadActivity` (activity.ts) reads LIGHT rows (just what
 * filtering and sorting need) already shaped for the viewer's privacy; everything here only narrows and orders them, in memory, like
 * `applyListView` does for a list. Only the page that is shown gets full card data (`hydrateActivity`).
 *
 * URL params (defaults left out, so a link keeps exactly the view): `type` (`movies` | `tv`; absent = all), `shelf` (`want` | `watching` |
 * `watched` | `stopped` | `all`; absent = the page's default shelf), `sort`, `q`, `rating` (`rated` | `unrated` | `4` | `3`), `review=1`,
 * `genres`, `released`, `len`, `mine=1` (on my services), `seen` (`unseen` | `seen`, friends only), `n` (how many to show).
 * `shelf=all` is the hidden "every shelf" scope behind the Ratings shortcut (`?shelf=all&rating=rated&sort=rated`).
 */
import { allowedSorts } from "./hide-ratings";
import { fold, formatSpec } from "./list-view";
import { fmtShort, usDay } from "./format";
import { fmtStars } from "./limits";
import { lengthLabel, parseLen, parseReleased, releasedLabel, resolveReleased } from "./movie-filters";
import { SHELF_SLUG, SHELVES, shelvesFor, type Shelf } from "./shelves";
import { cleanLine, type MediaType } from "./validation";

export type ActivityMedia = "all" | "movie" | "tv";
export const ACTIVITY_MEDIA: { key: ActivityMedia; label: string }[] = [
  { key: "all", label: "All" },
  { key: "movie", label: "Movies" },
  { key: "tv", label: "TV" },
];

/** A shelf, or "all" (every shelf: the scope of the Ratings shortcut). */
export type ActivityShelf = Shelf | "all";
export type RatingFilter = "any" | "rated" | "unrated" | "4" | "3";
export type SeenFilter = "any" | "unseen" | "seen";

const ANY_SHELF = ["want_to_watch", "watching", "watched", "stopped", "all"] as const satisfies readonly ActivityShelf[];
// A rating can sit on any shelf but Want to watch (where the Rating filter is hidden unless it is on), so the rating sorts follow the filter.
const RATED_SHELVES = ["watching", "watched", "stopped", "all"] as const satisfies readonly ActivityShelf[];
export const ACTIVITY_SORTS = [
  { key: "recent", label: "Recently updated", shelves: ANY_SHELF },
  { key: "watched", label: "Date watched", shelves: ["watched", "all"] },
  { key: "rated", label: "Date rated", shelves: RATED_SHELVES },
  { key: "rating", label: "Rating, high to low", shelves: RATED_SHELVES },
  { key: "added", label: "Date added", shelves: ANY_SHELF },
  { key: "release", label: "Release date", shelves: ANY_SHELF },
  { key: "streaming", label: "Streaming date", shelves: ANY_SHELF },
  { key: "rt", label: "Tomatometer", shelves: ANY_SHELF },
  { key: "pop", label: "Popcornmeter", shelves: ANY_SHELF },
  { key: "imdb", label: "IMDb rating", shelves: ANY_SHELF },
  { key: "title", label: "Title A–Z", shelves: ANY_SHELF },
] as const;
export type ActivitySort = (typeof ACTIVITY_SORTS)[number]["key"];
/** What every shelf sorts by when nothing is chosen (left out of URLs; the phone's sort pill shows a dot when it is something else). */
export const DEFAULT_SORT: ActivitySort = "recent";

/**
 * "Hide ratings" for the browser: score sorts (Tomatometer, Popcornmeter, IMDb) are gone for the user; on somebody ELSE's shelves their
 * stars go too (no rating sorts, no Rating filter, no "has a review"), while on my own shelves my own ratings stay.
 */
export type ActivityGuard = { hideRatings: boolean; self: boolean };
export const OPEN: ActivityGuard = { hideRatings: false, self: true };
const hidesStars = (g: ActivityGuard) => g.hideRatings && !g.self;
const RATING_SORT_KEYS = ["rated", "rating"];

/** The sorts that make sense on a shelf (a want-to-watch title has no watched date or rating). */
export const sortsFor = (shelf: ActivityShelf, g: ActivityGuard = OPEN) =>
  allowedSorts(ACTIVITY_SORTS, g.hideRatings).filter((s) => (s.shelves as readonly string[]).includes(shelf) && !(hidesStars(g) && RATING_SORT_KEYS.includes(s.key)));

/** The rating filters offered (none on somebody else's shelves when ratings are hidden). */
export const ratingFiltersFor = (g: ActivityGuard = OPEN) => (hidesStars(g) ? [] : RATING_FILTERS);

/** A view's params as a spoiler-free user may have them: the server ignores a score sort, and others' rating sort / filters. Identity otherwise. */
export function guardActivityParams(p: ActivityParams, g: ActivityGuard): ActivityParams {
  if (!g.hideRatings) return p;
  const sort = sortsFor(p.shelf, g).some((s) => s.key === p.sort) ? p.sort : DEFAULT_SORT;
  return hidesStars(g) ? { ...p, sort, rating: "any", review: false } : { ...p, sort };
}

export const RATING_FILTERS: { key: RatingFilter; label: string }[] = [
  { key: "any", label: "Any" },
  { key: "rated", label: "Rated" },
  { key: "unrated", label: "Unrated" },
  { key: "4", label: "4★ & up" },
  { key: "3", label: "3★ & up" },
];
export const SEEN_FILTERS: { key: SeenFilter; label: string }[] = [
  { key: "any", label: "Any" },
  { key: "unseen", label: "I haven’t seen it" },
  { key: "seen", label: "I’ve seen it" },
];

export const ACTIVITY_PAGE = 60;
export const ACTIVITY_MAX = 2000;

export type ActivityParams = {
  media: ActivityMedia;
  shelf: ActivityShelf;
  sort: ActivitySort;
  q: string;
  rating: RatingFilter;
  /** Only titles with a written review (the viewer may read). */
  review: boolean;
  genres: string[];
  /** A Released spec ("all", "this-year", "last-5", "2000-2010"…), canonical via parseReleased. */
  released: string;
  len: number | null;
  /** On my services (the viewer's). */
  mine: boolean;
  seen: SeenFilter;
  n: number;
};

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** The shelf's URL slug (`all` for the every-shelf scope). */
export const shelfSlug = (s: ActivityShelf): string => (s === "all" ? "all" : SHELF_SLUG[s]);
/** The shelves a media filter offers (Stopped is for shows only). */
export const shelvesOf = (media: ActivityMedia): readonly Shelf[] => shelvesFor(media === "movie" ? "movie" : "tv");

/** Anything from the URL → valid params (junk falls back to the default; nothing here can throw). */
export function parseActivityParams(raw: Raw, defaultShelf: Shelf, g: ActivityGuard = OPEN): ActivityParams {
  const t = one(raw.type);
  const media: ActivityMedia = t === "tv" ? "tv" : t === "movies" || t === "movie" ? "movie" : "all";
  const slug = one(raw.shelf);
  const shelf: ActivityShelf = slug === "all" ? "all" : (shelvesOf(media).find((s) => SHELF_SLUG[s] === slug) ?? defaultShelf);
  const sortKey = one(raw.sort);
  const sort = sortsFor(shelf, g).find((s) => s.key === sortKey)?.key ?? DEFAULT_SORT;
  const rating = ratingFiltersFor(g).find((r) => r.key === one(raw.rating))?.key ?? "any";
  const seen = SEEN_FILTERS.find((s) => s.key === one(raw.seen))?.key ?? "any";
  const rel = one(raw.released);
  const n = Math.floor(Number(one(raw.n)));
  return {
    media,
    shelf,
    sort,
    q: cleanLine(one(raw.q)).slice(0, 80),
    rating,
    review: one(raw.review) === "1" && !hidesStars(g),
    genres: [...new Set(one(raw.genres).split(",").map((g) => cleanLine(g).slice(0, 40)).filter(Boolean))].slice(0, 20),
    released: rel && rel !== "all" ? formatSpec(rel) : "all",
    len: parseLen(one(raw.len)),
    mine: one(raw.mine) === "1",
    seen,
    // The old Library's "Show all" (`?all=1`) means everything.
    n: one(raw.all) === "1" ? ACTIVITY_MAX : Number.isFinite(n) && n > 0 ? Math.min(ACTIVITY_MAX, Math.max(ACTIVITY_PAGE, n)) : ACTIVITY_PAGE,
  };
}

/** The query string of params (only what differs from the default); `fixed` params of the page (e.g. `tab`) come first. */
export function activityQuery(p: ActivityParams, defaultShelf: Shelf, fixed: Record<string, string> = {}): string {
  const u = new URLSearchParams(fixed);
  if (p.media === "tv") u.set("type", "tv");
  else if (p.media === "movie") u.set("type", "movies");
  if (p.shelf !== defaultShelf) u.set("shelf", shelfSlug(p.shelf));
  if (p.sort !== DEFAULT_SORT) u.set("sort", p.sort);
  if (p.q) u.set("q", p.q);
  if (p.rating !== "any") u.set("rating", p.rating);
  if (p.review) u.set("review", "1");
  if (p.genres.length) u.set("genres", p.genres.join(","));
  if (p.released !== "all") u.set("released", p.released);
  if (p.len !== null) u.set("len", String(p.len));
  if (p.mine) u.set("mine", "1");
  if (p.seen !== "any") u.set("seen", p.seen);
  if (p.n > ACTIVITY_PAGE) u.set("n", String(p.n));
  return u.toString();
}

/** Where a page's browser lives: `/library` (hash `#shelves`) or `/u/<handle>` (fixed `tab=shelves`-style params, none needed). */
export type ActivityBase = { path: string; hash?: string; fixed?: Record<string, string>; defaultShelf: Shelf };

/** The URL of a view: `patch` is applied to `p` (a change of filter / sort / shelf / media starts again at the first page). */
export function activityHref(base: ActivityBase, p: ActivityParams, patch: Partial<ActivityParams> = {}, g: ActivityGuard = OPEN): string {
  const next: ActivityParams = { ...p, ...patch, n: patch.n ?? ACTIVITY_PAGE };
  // A shelf the media doesn't have (Stopped for movies) or a sort the shelf doesn't have goes back to the default.
  if (next.shelf !== "all" && !shelvesOf(next.media).includes(next.shelf)) next.shelf = base.defaultShelf;
  if (!sortsFor(next.shelf, g).some((s) => s.key === next.sort)) next.sort = DEFAULT_SORT;
  const qs = activityQuery(next, base.defaultShelf, base.fixed);
  return `${base.path}${qs ? `?${qs}` : ""}${base.hash ? `#${base.hash}` : ""}`;
}

/** The Ratings shortcut: every rated title on any shelf, by date rated. */
export const RATED_PATCH: Partial<ActivityParams> = { shelf: "all", rating: "rated", sort: "rated" };

/** Filters (not shelf / media / sort / paging) that narrow the list: for Reset and the empty state. */
export function filtersActive(p: ActivityParams): boolean {
  return !!p.q || p.rating !== "any" || p.review || p.genres.length > 0 || p.released !== "all" || p.len !== null || p.mine || p.seen !== "any";
}
export const RESET_FILTERS: Partial<ActivityParams> = { q: "", rating: "any", review: false, genres: [], released: "all", len: null, mine: false, seen: "any" };

export const releasedText = (p: Pick<ActivityParams, "released">) => releasedLabel(parseReleased(p.released));
export const lenText = (p: Pick<ActivityParams, "len">) => (p.len === null ? "Any length" : lengthLabel(p.len));

/**
 * One title as the browser filters and sorts it: privacy already applied (`rating` / `hasReview` hold only what the viewer may see). A
 * light row: no card data (poster, overview, where to watch…); `hydrateActivity` adds that for the titles that are shown.
 */
export type ActivityTitle = {
  /** The browser's key (title-key.ts). */
  key: number;
  mediaType: MediaType;
  tmdbId: number;
  status: Shelf;
  addedAt: Date;
  statusChangedAt: Date;
  watchedAt: Date | null;
  rating: number | null;
  ratedAt: Date | null;
  hasReview: boolean;
  /** The name (search). */
  title: string;
  genres: string[];
  /** Minutes (a show: episode length). */
  runtime: number | null;
  /** Scores that count (reaching the viewer's review-count minimum); null = none / too few reviews. */
  tomatometer: number | null;
  popcornmeter: number | null;
  imdb: number | null;
  /** Keys of the services it is on (any offer type); only read when "On my services" is on, otherwise null. */
  serviceKeys: string[] | null;
  firstReleaseDate: string | null;
  sortTitle: string;
  /** When it became (or becomes) available to stream (movies: first home date, else announced; shows: latest season's premiere). */
  streamDate: string | null;
  /** A title on Want to watch that started streaming after it was added (mine only). */
  nowStreaming: boolean;
};

export type ActivityCtx = {
  /** The viewer's services (keys). */
  myServices: string[];
  /** Title keys the viewer has marked Watched (for "Seen by me" on a friend). */
  seen: ReadonlySet<number>;
  thisYear: number;
};

const time = (d: Date | null) => (d ? d.getTime() : null);
const inMedia = (e: ActivityTitle, media: ActivityMedia) => media === "all" || e.mediaType === media;
const onShelf = (e: ActivityTitle, shelf: ActivityShelf) => shelf === "all" || e.status === shelf;

/** Whether one title passes the filters (not shelf / media). */
export function matches(e: ActivityTitle, p: ActivityParams, ctx: ActivityCtx): boolean {
  if (p.q && !fold(p.q).split(" ").every((t) => fold(e.title).includes(t))) return false;
  if (p.rating === "rated" && e.rating === null) return false;
  if (p.rating === "unrated" && e.rating !== null) return false;
  if ((p.rating === "4" || p.rating === "3") && !(e.rating !== null && e.rating >= Number(p.rating) * 4)) return false;
  if (p.review && !e.hasReview) return false;
  if (p.genres.length && !e.genres.some((g) => p.genres.includes(g))) return false;
  if (p.released !== "all") {
    const r = resolveReleased(parseReleased(p.released), ctx.thisYear);
    const y = e.firstReleaseDate ? Number(e.firstReleaseDate.slice(0, 4)) : null;
    if (y === null || (r.from !== null && y < r.from) || (r.to !== null && y > r.to)) return false;
  }
  if (p.len !== null && !(e.runtime !== null && e.runtime <= p.len)) return false;
  if (p.mine && !(ctx.myServices.length > 0 && !!e.serviceKeys?.some((k) => ctx.myServices.includes(k)))) return false;
  if (p.seen !== "any" && ctx.seen.has(e.key) !== (p.seen === "seen")) return false;
  return true;
}

/** The comparator of a sort. Descending by a nullable value: missing values last; ties: most recently moved, then id. */
function compare(sort: ActivitySort): (a: ActivityTitle, b: ActivityTitle) => number {
  const moved = (a: ActivityTitle, b: ActivityTitle) => b.statusChangedAt.getTime() - a.statusChangedAt.getTime() || b.tmdbId - a.tmdbId;
  const desc = (f: (e: ActivityTitle) => number | string | null) => (a: ActivityTitle, b: ActivityTitle) => {
    const x = f(a);
    const y = f(b);
    if (x === y) return moved(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return x < y ? 1 : -1;
  };
  switch (sort) {
    case "watched":
      return desc((e) => time(e.watchedAt ?? (e.status === "watched" ? e.statusChangedAt : null)));
    case "rated":
      return desc((e) => time(e.ratedAt));
    case "rating":
      return (a, b) => {
        if (a.rating === b.rating) return desc((e) => time(e.ratedAt))(a, b);
        if (a.rating === null) return 1;
        if (b.rating === null) return -1;
        return b.rating - a.rating;
      };
    case "added":
      return desc((e) => e.addedAt.getTime());
    case "release":
      return desc((e) => e.firstReleaseDate);
    case "streaming":
      return desc((e) => e.streamDate);
    case "rt":
      return desc((e) => e.tomatometer);
    case "pop":
      return desc((e) => e.popcornmeter);
    case "imdb":
      return desc((e) => e.imdb);
    case "title":
      return (a, b) => (a.sortTitle || a.title.toLowerCase()).localeCompare(b.sortTitle || b.title.toLowerCase()) || moved(a, b);
    default:
      return moved;
  }
}
/** The titles on the shelf and media that pass the filters, in the chosen order. Input order doesn't matter. */
export function applyActivityView(entries: readonly ActivityTitle[], p: ActivityParams, ctx: ActivityCtx): ActivityTitle[] {
  return entries.filter((e) => inMedia(e, p.media) && onShelf(e, p.shelf) && matches(e, p, ctx)).sort(compare(p.sort));
}

export type ActivityCounts = { shelves: Record<Shelf, number>; /** Every shelf. */ all: number; /** Titles with a rating the viewer may see, on any shelf. */ rated: number };

/** Shelf counts for the pills (they follow Media, not the other filters), and the rated total behind "N ratings". */
export function activityCounts(entries: readonly ActivityTitle[], media: ActivityMedia): ActivityCounts {
  const shelves = Object.fromEntries(SHELVES.map((s) => [s, 0])) as Record<Shelf, number>;
  let all = 0;
  let rated = 0;
  for (const e of entries) {
    if (!inMedia(e, media)) continue;
    shelves[e.status]++;
    all++;
    if (e.rating !== null) rated++;
  }
  return { shelves, all, rated };
}

/** Genres of the titles on the shelf (and media), with how many have each (most first), for the Genre filter. */
export function activityGenres(entries: readonly ActivityTitle[], p: Pick<ActivityParams, "media" | "shelf">): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const e of entries) if (inMedia(e, p.media) && onShelf(e, p.shelf)) for (const g of e.genres) m.set(g, (m.get(g) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const day = (d: Date) => fmtShort(usDay(d));

/**
 * The line under a card, one rule for everybody: the rating (when the viewer may see it) and a date that follows the sort:
 * "★ 4.5 · Watched Nov 26", "★ 4 · Rated Nov 27" (Date rated), "Added Nov 20" (Date added), "Streaming since Nov 10" (Streaming date).
 */
export function activityNote(e: ActivityTitle, sort: ActivitySort, today: string = usDay(new Date())): string {
  const stars = e.rating !== null ? `★ ${fmtStars(e.rating)} · ` : "";
  const byStatus =
    e.status === "want_to_watch"
      ? `Added ${day(e.addedAt)}`
      : e.status === "watching"
        ? `Started ${day(e.statusChangedAt)}`
        : e.status === "stopped"
          ? `Stopped ${day(e.statusChangedAt)}`
          : `Watched ${day(e.watchedAt ?? e.statusChangedAt)}`;
  let when = byStatus;
  if (sort === "added") when = `Added ${day(e.addedAt)}`;
  else if (sort === "rated" && e.ratedAt) when = `Rated ${day(e.ratedAt)}`;
  else if (sort === "release" && e.firstReleaseDate) when = `Released ${e.firstReleaseDate.slice(0, 4)}`;
  else if (sort === "streaming") {
    if (!e.streamDate) when = e.mediaType === "tv" ? "No date yet" : "Not streaming yet";
    else {
      const d = fmtShort(e.streamDate);
      when = e.mediaType === "tv" ? (e.streamDate > today ? `New season ${d}` : `Latest season ${d}`) : e.streamDate > today ? `Streaming ${d}` : `Streaming since ${d}`;
    }
  }
  return stars + when;
}
