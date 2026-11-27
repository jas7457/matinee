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
  };
}

/** The shelves a media filter offers. */
export const shelvesOf = (media: LibraryMedia): readonly Shelf[] => shelvesFor(media === "movie" ? "movie" : "tv");

/** `/library?…#shelves` for a media filter + shelf (defaults left out of the URL). */
export function shelfHref(media: LibraryMedia, shelf: Shelf, opts: { all?: boolean } = {}): string {
  const q = new URLSearchParams();
  if (media === "tv") q.set("type", "tv");
  else if (media === "movie") q.set("type", "movies");
  if (shelf !== "want_to_watch") q.set("shelf", SHELF_SLUG[shelf]);
  if (opts.all) q.set("all", "1");
  const qs = q.toString();
  return `/library${qs ? `?${qs}` : ""}#shelves`;
}

/** Titles of both kinds on one shelf, most recently moved first (the stable tie-break keeps the order deterministic). */
export function mergeShelf<T extends { statusChangedAt: Date }>(a: T[], b: T[]): T[] {
  return [...a, ...b].sort((x, y) => y.statusChangedAt.getTime() - x.statusChangedAt.getTime());
}

export const SHELF_CAP = 12;
export const LISTS_CAP = 4;
export const RATINGS_CAP = 12;
