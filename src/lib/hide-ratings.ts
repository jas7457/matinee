/**
 * "Hide ratings" (spoiler-free browsing, Settings → Browsing). Pure and shared by server and browser: what counts as a score, and the
 * one place that says which sorts, filters and URL params a spoiler-free user does not get. The setting itself lives in
 * `user_settings.hide_ratings` (read by `getHideRatings`, src/lib/hide-ratings-db.ts); the data layers take it as a plain boolean and
 * leave scores, stars and reviews of other people out of what they return, so none of it is ever rendered or sent to the browser.
 */

/** Sort keys that rank by a score: the browse pages (`tomatometer` / `popcornmeter` / `imdb`), lists and the activity browser (`rt` / `pop` / `imdb`). Popularity ("Most popular") is not one. */
export const SCORE_SORT_KEYS: readonly string[] = ["tomatometer", "popcornmeter", "imdb", "rt", "pop"];

/** Is this sort key a score sort? (The activity browser's `rating` is the viewer's OWN rating and stays.) */
export const isScoreSort = (key: string | undefined | null): boolean => !!key && SCORE_SORT_KEYS.includes(key);

/** The review-count minimums (critics / audience / votes): they decide which titles are HIDDEN from browse pages, which applies to a spoiler-free user too. */
export const MINIMUM_PARAM_KEYS: readonly string[] = ["critics", "audience", "votes"];

/** URL params that filter by a score or by how many reviews count (Score pill, "Only trust scores with at least"). */
export const SCORE_PARAM_KEYS: readonly string[] = ["rt", "pop", "imdb", ...MINIMUM_PARAM_KEYS];

/** Keep only the options that are allowed for this user (menus and the server agree: both call this). */
export const allowedSorts = <T extends { key: string }>(sorts: readonly T[], hide: boolean): readonly T[] => (hide ? sorts.filter((s) => !isScoreSort(s.key)) : sorts);

/**
 * Params of a page with the score filters and score sorts taken out (a spoiler-free user's view of a URL, a saved default or a
 * smart list): the server ignores them, and the client never sees them, so no "Reset" appears for something that isn't applied.
 * `keepMinimums`: leave the review-count minimums (`critics` / `audience` / `votes`) in. They are not about spoilers: they decide which
 * titles the browse pages hide, and that rule applies to a spoiler-free user with the list's own stored values, so every place that
 * RUNS a query (the pages, the counts, a shared list) keeps them; only the score filters (`rt` / `pop` / `imdb`) and score sorts go.
 */
export function stripScoreParams<T extends Record<string, string | undefined>>(params: T, hide: boolean, opts: { keepMinimums?: boolean } = {}): T {
  if (!hide) return params;
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(params)) {
    if (SCORE_PARAM_KEYS.includes(k) && !(opts.keepMinimums && MINIMUM_PARAM_KEYS.includes(k))) continue;
    if (k === "sort" && isScoreSort(v)) continue;
    out[k] = v;
  }
  return out as T;
}

/** The quiet line that stands where a whole reviews block would be. */
export const REVIEWS_HIDDEN_TEXT = "Reviews hidden (Settings → Browsing)";
/** The line on a smart list whose rules include a score. */
export const SCORE_FILTER_HIDDEN_TEXT = "Score filter hidden";

/** What a score slot holds when ratings are hidden (never a number). */
export const HIDDEN_SCORE = { value: null, count: null, faded: false, hidden: true } as const;
