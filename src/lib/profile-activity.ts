/**
 * What a profile page reads from its URL (pure, tested): the tab, the Shelves browser's params (old `?tab=watched|want|watching|stopped|ratings`
 * links keep working) and the header's links (always built from the defaults: a click on "12 watched" never inherits the current filters).
 */
import { RATED_PATCH, activityHref, parseActivityParams, type ActivityBase, type ActivityParams } from "./activity-view";
import type { Shelf } from "./shelves";

export const PROFILE_TAB_IDS = ["shelves", "reviews", "friends", "lists"] as const;
export type ProfileTabId = (typeof PROFILE_TAB_IDS)[number];

/** A profile opens on what they watched (my Library opens on what I still want to watch). */
export const PROFILE_SHELF = "watched" as const;
export const profileBase = (handle: string): ActivityBase => ({ path: `/u/${handle}`, defaultShelf: PROFILE_SHELF });

/** The old tabs that are shelves now (value = the shelf's URL slug). */
const LEGACY_SHELF: Record<string, string> = { watching: "watching", want: "want", watched: "watched", stopped: "stopped" };

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const legacyOf = (sp: Raw) => {
  const t = one(sp.tab);
  return t && (Object.hasOwn(LEGACY_SHELF, t) || t === "ratings") ? t : undefined;
};

/** The tab shown: `?tab=` when the viewer may see it (old shelf tabs mean Shelves), else Shelves, or Reviews when the shelves are hidden. */
export function profileTab(sp: Raw, available: readonly ProfileTabId[], shelvesVisible: boolean): ProfileTabId {
  const t = one(sp.tab);
  const wanted = legacyOf(sp) ? "shelves" : t;
  return available.find((id) => id === wanted) ?? (shelvesVisible ? "shelves" : "reviews");
}

/**
 * The Shelves browser's params of a profile. `?tab=watched` (any old shelf tab) is that shelf, `?tab=ratings` is the Ratings shortcut
 * (every rated title, by date rated); an explicit `shelf` wins. On my own profile `seen` means nothing (it would only say "yes"), so it is dropped.
 */
export function profileActivityParams(sp: Raw, self = false, hideRatings = false): ActivityParams {
  const legacy = legacyOf(sp);
  const raw: Raw =
    legacy === "ratings" && !sp.shelf ? { ...sp, shelf: "all", rating: "rated", sort: "rated" } : legacy && legacy !== "ratings" && !sp.shelf ? { ...sp, shelf: LEGACY_SHELF[legacy] } : sp;
  const p = parseActivityParams(raw, PROFILE_SHELF, { hideRatings, self });
  return self ? { ...p, seen: "any" } : p;
}

const defaults = () => parseActivityParams({}, PROFILE_SHELF);
/** "N ratings" in the header: every rated title, by date rated (the same for everybody, whatever filters are on now). */
export const profileRatingsHref = (handle: string): string => activityHref(profileBase(handle), defaults(), RATED_PATCH);
/** "N watched" / "N want to watch": that shelf, no filters. */
export const profileShelfHref = (handle: string, shelf: Shelf): string => activityHref(profileBase(handle), defaults(), { shelf });
