"use server";

import { db } from "@/db";
import { addDays, todayUS } from "@/lib/format";
import { parseFilters, type RawParams, type Scope } from "@/lib/movie-filters";
import { queryMovies, type MoviePage } from "@/lib/movies-query";
import { RAIL_DAYS } from "@/lib/rail";
import { parseShowFilters } from "@/lib/show-filters";
import { queryShows, SHOW_PAGE_SIZE, type ShowPage } from "@/lib/shows-query";

/** Next page for endless scroll. `params` are the page's effective filters; `scope` is the page ("home" unless it's "theaters"). */
export async function loadMoreMovies(params: Record<string, string>, offset: number, scope?: Scope): Promise<MoviePage> {
  const raw: RawParams = typeof params === "object" && params ? params : {};
  const sc: Scope = scope === "theaters" ? "theaters" : "home";
  const f = parseFilters(raw, sc);
  return queryMovies(db, f, {
    scope: sc,
    offset: Math.min(10000, Math.max(0, Math.floor(Number(offset)) || 0)),
    // Newest first: the "New this week" / "Opening this week" rail above already shows the latest, so the grid continues after it.
    homeBefore: f.sort === "newest" ? addDays(todayUS(), -RAIL_DAYS) : undefined,
  });
}

/** Next page of the TV list for endless scroll. `params` are the page's effective filters (`when=soon` = Coming soon); `offset` is how many shows the page already holds. */
export async function loadMoreShows(params: Record<string, string>, offset: number): Promise<ShowPage> {
  const raw: RawParams = typeof params === "object" && params ? params : {};
  const f = parseShowFilters(raw);
  const soon = f.when === "soon";
  const off = Math.min(10000, Math.max(0, Math.floor(Number(offset)) || 0));
  return queryShows(db, f, soon ? "soon" : "now", Math.floor(off / SHOW_PAGE_SIZE) + 1, {
    // Newest first: the "New this week" rail above shows the latest seasons, so the grid continues after it.
    newBefore: !soon && f.sort === "newest" ? addDays(todayUS(), -RAIL_DAYS) : undefined,
  });
}
