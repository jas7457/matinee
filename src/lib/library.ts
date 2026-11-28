/**
 * Library page model (pure, no server imports): which media the Shelves show (All · Movies · TV), which shelf, and the URLs.
 * Old URLs keep working: `?type=tv` and `?shelf=watching|watched|stopped` mean what they always did; a bare `/library` used to be
 * Movies and is now All.
 */
import { parseReviewKind, type ReviewKind } from "./review-rows";
import { SHELF_SLUG, shelfFromSlug, shelvesFor, type Shelf } from "./shelves";

export type LibraryMedia = "all" | "movie" | "tv";
export const LIBRARY_MEDIA: { key: LibraryMedia; label: string }[] = [
  { key: "all", label: "All" },
  { key: "movie", label: "Movies" },
  { key: "tv", label: "TV" },
];

/** Shelf order: most recently moved (default), date added to the library, or the date it became available to stream. */
export type ShelfSort = "recent" | "added" | "streaming";
export const SHELF_SORTS: { key: ShelfSort; label: string }[] = [
  { key: "recent", label: "Recently updated" },
  { key: "added", label: "Date added" },
  { key: "streaming", label: "Streaming date" },
];
const parseShelfSort = (v: string | undefined): ShelfSort => (v === "added" || v === "streaming" ? v : "recent");

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export type LibraryParams = {
  media: LibraryMedia;
  shelf: Shelf;
  /** Show every title of the shelf instead of the first few. */
  allShelf: boolean;
  /** Show every list / rating instead of the first few. */
  allLists: boolean;
  allRatings: boolean;
  /** The kind filter of "My reviews" (`?rk=`): All · Movies · TV · Seasons · Episodes. */
  reviewKind: ReviewKind;
  /** Shelf order (`?sort=added|streaming`; default recent). */
  sort: ShelfSort;
};

export function parseLibraryParams(sp: Raw): LibraryParams {
  const t = first(sp.type);
  const media: LibraryMedia = t === "tv" ? "tv" : t === "movies" || t === "movie" ? "movie" : "all";
  return {
    media,
    // "All" includes TV, so it has the Stopped shelf too (only TV titles can be on it).
    shelf: shelfFromSlug(first(sp.shelf), media === "movie" ? "movie" : "tv"),
    allShelf: first(sp.all) === "1",
    allLists: first(sp.lists) === "all",
    allRatings: first(sp.ratings) === "all",
    reviewKind: parseReviewKind(first(sp.rk)),
    sort: parseShelfSort(first(sp.sort)),
  };
}

/** The shelves a media filter offers. */
export const shelvesOf = (media: LibraryMedia): readonly Shelf[] => shelvesFor(media === "movie" ? "movie" : "tv");

/** `/library?…#shelves` for a media filter + shelf (defaults left out of the URL). */
export function shelfHref(media: LibraryMedia, shelf: Shelf, opts: { all?: boolean; sort?: ShelfSort } = {}): string {
  const q = new URLSearchParams();
  if (media === "tv") q.set("type", "tv");
  else if (media === "movie") q.set("type", "movies");
  if (shelf !== "want_to_watch") q.set("shelf", SHELF_SLUG[shelf]);
  if (opts.all) q.set("all", "1");
  if (opts.sort && opts.sort !== "recent") q.set("sort", opts.sort);
  const qs = q.toString();
  return `/library${qs ? `?${qs}` : ""}#shelves`;
}

/** Titles of both kinds on one shelf, most recently moved first (the stable tie-break keeps the order deterministic). */
export function mergeShelf<T extends { statusChangedAt: Date }>(a: T[], b: T[]): T[] {
  return [...a, ...b].sort((x, y) => y.statusChangedAt.getTime() - x.statusChangedAt.getTime());
}

/**
 * Orders a merged shelf. `added`: newest addition first. `streaming`: the date it became (or becomes) available to stream, latest first,
 * so announced dates sit at the top and long-available titles further down; titles with no known date go last. Ties: most recently moved.
 */
export function sortShelf<T extends { statusChangedAt: Date; addedAt: Date; streamDate: string | null }>(rows: T[], sort: ShelfSort): T[] {
  const moved = (x: T, y: T) => y.statusChangedAt.getTime() - x.statusChangedAt.getTime();
  if (sort === "added") return [...rows].sort((x, y) => y.addedAt.getTime() - x.addedAt.getTime() || moved(x, y));
  if (sort === "streaming")
    return [...rows].sort((x, y) => {
      if (x.streamDate === y.streamDate) return moved(x, y);
      if (!x.streamDate) return 1;
      if (!y.streamDate) return -1;
      return x.streamDate < y.streamDate ? 1 : -1;
    });
  return [...rows].sort(moved);
}

export const SHELF_CAP = 12;
export const LISTS_CAP = 4;
export const RATINGS_CAP = 12;
