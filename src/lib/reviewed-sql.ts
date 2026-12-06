import { sql, type AnyColumn, type SQL } from "drizzle-orm";

/** The six rating columns of a title (`ratings` for movies, `show_ratings` for shows). */
export type ReviewColumns = {
  critic: AnyColumn;
  criticCount: AnyColumn;
  audience: AnyColumn;
  audienceCount: AnyColumn;
  imdb: AnyColumn;
  imdbVotes: AnyColumn;
};

/** The three review-count minimums ("Hide titles with fewer reviews than", Settings → Browsing). */
export type ReviewMinimums = { minCritics: number; minAudience: number; minVotes: number };

/**
 * "Any score" rule of the review-count minimums, as SQL: a title stays when at least one of its scores has enough reviews:
 * a Tomatometer with ≥ `minCritics` critic reviews, OR a Popcornmeter with ≥ `minAudience` ratings, OR an IMDb rating with ≥ `minVotes` votes.
 * A minimum of 0 ("Any") keeps every title that has that score at all. All three at 0 hides nothing (returns `undefined`, no condition:
 * a title with no scores at all stays). A title with no ratings row has no scores and goes when any minimum is above 0.
 * Browse pages only (At home / In theaters / TV Now, their counts and option counts, smart lists, "For you", More like this).
 */
export function hasTrustedScoreCond(c: ReviewColumns, t: ReviewMinimums): SQL | undefined {
  if (t.minCritics <= 0 && t.minAudience <= 0 && t.minVotes <= 0) return undefined;
  return sql`((${c.critic} is not null and coalesce(${c.criticCount}, 0) >= ${t.minCritics}) or (${c.audience} is not null and coalesce(${c.audienceCount}, 0) >= ${t.minAudience}) or (${c.imdb} is not null and coalesce(${c.imdbVotes}, 0) >= ${t.minVotes}))`;
}

/** In theaters: a film whose theatrical date is within this many days is exempt from the rule (its first reviews are still coming in). */
export const RECENT_THEATRICAL_DAYS = 14;

/** TV Now: a show whose latest season premiered within this many days is exempt from the rule (same idea as new films in theaters). */
export const RECENT_SEASON_DAYS = 14;
