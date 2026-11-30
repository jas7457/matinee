import "server-only";
import { db } from "@/db";
import { todayIn, type CountryCode } from "./countries";
import { HIDDEN_SCORE } from "./hide-ratings";
import { applyHideRatings, parseFilters } from "./movie-filters";
import type { MovieItem } from "./movies-query";
import { toCardItem, type TmdbMovieHit } from "./search";
import { getKnownMovies } from "./search-db";

export type SearchCard = { item: MovieItem; note: string };

/** Poster cards for TMDB movie hits: our scores and services where we know the movie, TMDB's poster and year otherwise. `hideRatings`: no scores at all ("Hide ratings"). */
export async function toCards(hits: TmdbMovieHit[], country: CountryCode, hideRatings = false): Promise<SearchCard[]> {
  const known = await getKnownMovies(db, hits.map((h) => h.id), applyHideRatings(parseFilters({}), hideRatings), country);
  const today = todayIn(country);
  const seen = new Set<number>();
  return hits
    .filter((h) => !seen.has(h.id) && seen.add(h.id))
    .map((h) => toCardItem(h, known.get(h.id), today))
    // A movie we hold nothing for has no scores to hide, but its card would still say "No scores yet".
    .map((c) => (hideRatings ? { ...c, item: { ...c.item, tomatometer: HIDDEN_SCORE, popcornmeter: HIDDEN_SCORE, imdb: HIDDEN_SCORE } } : c));
}
