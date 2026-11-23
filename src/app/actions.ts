"use server";

import { db } from "@/db";
import { addDays, todayUS } from "@/lib/format";
import { parseFilters, type RawParams } from "@/lib/movie-filters";
import { queryMovies, type MoviePage } from "@/lib/movies-query";
import { RAIL_DAYS } from "@/lib/rail";

/** Next page for endless scroll. `params` are the page's effective filters. */
export async function loadMoreMovies(params: Record<string, string>, offset: number): Promise<MoviePage> {
  const raw: RawParams = typeof params === "object" && params ? params : {};
  const f = parseFilters(raw);
  return queryMovies(db, f, {
    offset: Math.min(10000, Math.max(0, Math.floor(Number(offset)) || 0)),
    // Newest first: the "New this week" rail above already shows the latest, so the grid continues after it.
    homeBefore: f.sort === "newest" ? addDays(todayUS(), -RAIL_DAYS) : undefined,
  });
}
