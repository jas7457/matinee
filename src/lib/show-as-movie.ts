import type { MovieItem } from "./movies-query";
import type { ShowItem } from "./shows-query";

/**
 * A show in the shape of a movie card item, for code that works on both (a list's sorting / filtering / counting): name → title, episode
 * length → runtime, first air date → release date. Rendering still uses the real `ShowItem` (`ShowCard`).
 */
export function showAsMovie(s: ShowItem): MovieItem {
  return {
    tmdbId: s.tmdbId,
    title: s.name,
    posterPath: s.posterPath,
    backdropPath: s.backdropPath,
    posterColor: s.posterColor,
    trailerKey: s.trailerKey,
    overview: s.overview,
    runtime: s.episodeRunTime,
    usTheatricalDate: null,
    homeReleaseDate: s.firstAirDate,
    homeFallback: false,
    homeLabel: s.chip,
    theatersLabel: s.chip,
    atHome: s.where.length > 0,
    genres: s.genres,
    tomatometer: s.tomatometer,
    popcornmeter: s.popcornmeter,
    imdb: s.imdb,
    where: s.where,
    soon: null,
  };
}
