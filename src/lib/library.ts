/**
 * Library page model (pure, no server imports): the Shelves browser's params (shared with profiles: see activity-view.ts), which lists /
 * which kind of reviews to show, and the Ratings shortcut. Old URLs keep working: `?type=tv`, `?shelf=watching|watched|stopped`,
 * `?sort=added|streaming` and `?all=1` mean what they always did; a bare `/library` is All media on Want to watch.
 */
import { RATED_PATCH, activityHref, parseActivityParams, type ActivityBase, type ActivityParams } from "./activity-view";
import { parseReviewKind, type ReviewKind } from "./review-rows";

/** All · Movies · TV (the switch of the Library shelves, profiles and the person page). */
export type LibraryMedia = "all" | "movie" | "tv";
export const LIBRARY_MEDIA: { key: LibraryMedia; label: string }[] = [
  { key: "all", label: "All" },
  { key: "movie", label: "Movies" },
  { key: "tv", label: "TV" },
];

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Where the Library's shelf browser lives (default shelf: what I still want to watch). */
export const LIBRARY_BASE: ActivityBase = { path: "/library", hash: "shelves", defaultShelf: "want_to_watch" };

export type LibraryParams = {
  /** The shelves browser: media, shelf, sort, filters, paging. */
  activity: ActivityParams;
  /** Show every list instead of the first few. */
  allLists: boolean;
  /** The kind filter of "My reviews" (`?rk=`): All · Movies · TV · Seasons · Episodes. */
  reviewKind: ReviewKind;
};

export function parseLibraryParams(sp: Raw): LibraryParams {
  return {
    // My own shelves: "Seen by me" is meaningless (every title is mine), whatever the URL says.
    activity: { ...parseActivityParams(sp, LIBRARY_BASE.defaultShelf), seen: "any" },
    allLists: first(sp.lists) === "all",
    reviewKind: parseReviewKind(first(sp.rk)),
  };
}

/** The Ratings shortcut (Library jump link): everything I rated, on any shelf, by date rated. */
export const ratingsHref = (): string => activityHref(LIBRARY_BASE, parseActivityParams({}, LIBRARY_BASE.defaultShelf), RATED_PATCH);

export const LISTS_CAP = 4;

/** Old Library URLs that now live elsewhere: "Your ratings → see all" (`?ratings=all`) is the Ratings shortcut. Null = nothing to redirect. */
export const legacyLibraryRedirect = (sp: Raw): string | null => (first(sp.ratings) === "all" ? ratingsHref() : null);
