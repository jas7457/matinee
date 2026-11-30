/** IMDb episode ratings on the show page (pure, client-safe; tested in episode-ratings.test.ts). The data comes from OMDb (src/sync/omdb.ts). */
import { imdbTitleUrl } from "./outbound-links";

export interface RatedEpisode {
  airDate: string | null;
  imdbRating?: number | null;
}

/** A season's average only shows when at least this share of its aired episodes is rated. */
export const AVERAGE_MIN_SHARE = 0.5;

/** "8.4" (one decimal, always). */
export const fmtImdb = (n: number) => n.toFixed(1);

/**
 * The season's IMDb average: the mean of the rated episodes (one decimal), only when at least half of the aired episodes are rated.
 * `aired` = episodes dated on or before `today`; unaired ones never count (they have no rating yet anyway).
 */
export function seasonImdbAverage(episodes: readonly RatedEpisode[], today: string): number | null {
  const aired = episodes.filter((e) => e.airDate && e.airDate <= today);
  const rated = aired.filter((e) => typeof e.imdbRating === "number" && e.imdbRating > 0);
  if (!rated.length || rated.length < aired.length * AVERAGE_MIN_SHARE) return null;
  const mean = rated.reduce((s, e) => s + (e.imdbRating as number), 0) / rated.length;
  return Math.round(mean * 10) / 10;
}

/** The link of an episode's rating: its IMDb page (validated), or null for plain text. */
export const episodeImdbUrl = (imdbId: string | null | undefined) => imdbTitleUrl(imdbId);
