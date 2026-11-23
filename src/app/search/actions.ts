"use server";

import { headers } from "next/headers";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { normalizeQuery, MAX_PAGE, type SearchPerson } from "@/lib/search";
import { toCards, type SearchCard } from "@/lib/search-cards";
import { searchMovies, searchPeople } from "@/lib/tmdb-search";

const limiter = createLimiter(60, 60_000);

export type SearchMore = { movies: SearchCard[]; people: SearchPerson[]; hasMore: boolean };

/** Search page "Load more": the next page of movies or people (validated like /api/search, same per-IP limit). */
export async function loadMoreSearch(rawQ: string, type: "movie" | "person", rawPage: number): Promise<SearchMore> {
  const q = normalizeQuery(rawQ);
  const page = Math.floor(Number(rawPage));
  const empty: SearchMore = { movies: [], people: [], hasMore: false };
  if (!q || (type !== "movie" && type !== "person") || !Number.isInteger(page) || page < 2 || page > MAX_PAGE) return empty;
  if (!limiter.hit(clientIp(await headers()))) return empty;
  if (type === "person") {
    const r = await searchPeople(q, page);
    return { movies: [], people: r.results, hasMore: r.page < Math.min(r.totalPages, MAX_PAGE) };
  }
  const r = await searchMovies(q, page);
  return { movies: await toCards(r.results), people: [], hasMore: r.page < Math.min(r.totalPages, MAX_PAGE) };
}
