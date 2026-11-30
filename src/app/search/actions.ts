"use server";

import { getCountry } from "@/lib/country-db";
import { headers } from "next/headers";
import { db } from "@/db";
import { searchUsers, USER_SEARCH_MAX_OFFSET, USER_SEARCH_PAGE, type Person, type RelState } from "@/lib/friends";
import { clientIp } from "@/lib/ip-rate-limit";
import { searchNotInterested } from "@/lib/search-not-interested";
import { normalizeQuery, mergeTv, MAX_PAGE, type SearchPerson, type SearchTv } from "@/lib/search";
import { toCards, type SearchCard } from "@/lib/search-cards";
import { searchLimiter, userSearchLimiter } from "@/lib/search-limit";
import { getSessionUser } from "@/lib/session";
import { loadHideRatings } from "@/lib/hide-ratings-db";
import { searchMovies, searchPeople, searchTv } from "@/lib/tmdb-search";

export type SearchMore = { movies: SearchCard[]; tv: SearchTv[]; people: SearchPerson[]; hasMore: boolean; /** Title keys of these results the signed-in viewer marked "Not interested" (for the card marker). */ notInterested?: number[] };

/** Which of these results the signed-in viewer (session) marked "Not interested"; never fails the search. */
async function marked(movieIds: number[], showIds: number[]): Promise<number[]> {
  const user = await getSessionUser();
  return user ? searchNotInterested(user.id, movieIds, showIds) : [];
}

/** Search page "Load more": the next page of movies, TV shows or people (validated like /api/search, same per-IP limit). */
export async function loadMoreSearch(rawQ: string, type: "movie" | "tv" | "person", rawPage: number): Promise<SearchMore> {
  const q = normalizeQuery(rawQ);
  const page = Math.floor(Number(rawPage));
  const empty: SearchMore = { movies: [], tv: [], people: [], hasMore: false };
  if (!q || (type !== "movie" && type !== "tv" && type !== "person") || !Number.isInteger(page) || page < 2 || page > MAX_PAGE) return empty;
  if (!searchLimiter.hit(clientIp(await headers()))) return empty;
  try {
    if (type === "person") {
      const r = await searchPeople(q, page);
      return { movies: [], tv: [], people: r.results, hasMore: r.page < Math.min(r.totalPages, MAX_PAGE) };
    }
    if (type === "tv") {
      const r = await searchTv(q, page);
      const tv = mergeTv(r.results);
      return { movies: [], tv, people: [], hasMore: r.page < Math.min(r.totalPages, MAX_PAGE), notInterested: await marked([], tv.map((t) => t.id)) };
    }
    const r = await searchMovies(q, page);
    const [me, country] = await Promise.all([getSessionUser(), getCountry()]);
    const hide = me ? await loadHideRatings(db, me.id).catch(() => true) : false;
    const movies = await toCards(r.results, country, hide);
    return { movies, tv: [], people: [], hasMore: r.page < Math.min(r.totalPages, MAX_PAGE), notInterested: await marked(movies.map((c) => c.item.tmdbId), []) };
  } catch (err) {
    console.error("search load-more failed:", err instanceof Error ? err.message : err);
    throw new Error("Search is unavailable right now."); // the page shows its "Couldn't load more" notice
  }
}

export type SearchMoreUsers = { users: (Person & { state: RelState })[]; hasMore: boolean };

/** Search page "Load more users": the next 10 Matinee users from `offset` (session user only; same blocks and limits as the first page). */
export async function loadMoreUsers(rawQ: string, rawOffset: number): Promise<SearchMoreUsers> {
  const empty: SearchMoreUsers = { users: [], hasMore: false };
  const q = normalizeQuery(rawQ);
  const offset = Math.floor(Number(rawOffset));
  if (!q || !Number.isInteger(offset) || offset < USER_SEARCH_PAGE || offset > USER_SEARCH_MAX_OFFSET) return empty;
  if (!userSearchLimiter.hit(clientIp(await headers()))) return empty;
  const me = await getSessionUser();
  if (!me) return empty;
  try {
    const r = await searchUsers(db, me.id, q, { limit: USER_SEARCH_PAGE, offset });
    return { users: r.users, hasMore: r.hasMore };
  } catch (err) {
    console.error("user search load-more failed:", err instanceof Error ? err.message : err);
    throw new Error("Search is unavailable right now.");
  }
}
