"use server";

import { headers } from "next/headers";
import { clientIp } from "@/lib/ip-rate-limit";
import { normalizeQuery, MAX_PAGE, type SearchPerson } from "@/lib/search";
import { toCards, type SearchCard } from "@/lib/search-cards";
import { searchLimiter } from "@/lib/search-limit";
import { searchMovies, searchPeople } from "@/lib/tmdb-search";

export type SearchMore = { movies: SearchCard[]; people: SearchPerson[]; hasMore: boolean };

/** Search page "Load more": the next page of movies or people (validated like /api/search, same per-IP limit). */
export async function loadMoreSearch(rawQ: string, type: "movie" | "person", rawPage: number): Promise<SearchMore> {
  const q = normalizeQuery(rawQ);
  const page = Math.floor(Number(rawPage));
  const empty: SearchMore = { movies: [], people: [], hasMore: false };
  if (!q || (type !== "movie" && type !== "person") || !Number.isInteger(page) || page < 2 || page > MAX_PAGE) return empty;
  if (!searchLimiter.hit(clientIp(await headers()))) return empty;
  try {
    if (type === "person") {
      const r = await searchPeople(q, page);
      return { movies: [], people: r.results, hasMore: r.page < Math.min(r.totalPages, MAX_PAGE) };
    }
    const r = await searchMovies(q, page);
    return { movies: await toCards(r.results), people: [], hasMore: r.page < Math.min(r.totalPages, MAX_PAGE) };
  } catch (err) {
    console.error("search load-more failed:", err instanceof Error ? err.message : err);
    throw new Error("Search is unavailable right now."); // the page shows its "Couldn't load more" notice
  }
}
