import "server-only";
import { db } from "@/db";
import { todayUS } from "./format";
import { parseFilters } from "./movie-filters";
import type { MovieItem } from "./movies-query";
import { toCardItem, type TmdbMovieHit } from "./search";
import { getKnownMovies } from "./search-db";

export type SearchCard = { item: MovieItem; note: string };

/** Poster cards for TMDB movie hits: our scores and services where we know the movie, TMDB's poster and year otherwise. */
export async function toCards(hits: TmdbMovieHit[]): Promise<SearchCard[]> {
  const known = await getKnownMovies(db, hits.map((h) => h.id), parseFilters({}));
  const today = todayUS();
  const seen = new Set<number>();
  return hits.filter((h) => !seen.has(h.id) && seen.add(h.id)).map((h) => toCardItem(h, known.get(h.id), today));
}
