"use server";

import { db } from "@/db";
import { parseFilters, type RawParams } from "@/lib/movie-filters";
import { queryMovies, type MoviePage } from "@/lib/movies-query";

/** Next page for endless scroll. `params` are the page's URL search params. */
export async function loadMoreMovies(params: Record<string, string>, offset: number): Promise<MoviePage> {
  const raw: RawParams = typeof params === "object" && params ? params : {};
  return queryMovies(db, parseFilters(raw), { offset: Math.min(10000, Math.max(0, Math.floor(Number(offset)) || 0)) });
}
