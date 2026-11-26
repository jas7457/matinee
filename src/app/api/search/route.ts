import { NextResponse } from "next/server";
import { db } from "@/db";
import { todayUS } from "@/lib/format";
import { clientIp } from "@/lib/ip-rate-limit";
import { parseFilters } from "@/lib/movie-filters";
import { TV_ENABLED } from "@/lib/features";
import { dropdownGroups, mergeMovies, mergeTv, parseSearchRequest, type SearchResponse } from "@/lib/search";
import { getKnownMovies } from "@/lib/search-db";
import { searchLimiter } from "@/lib/search-limit";
import { searchMovies, searchMulti, searchPeople, searchTv } from "@/lib/tmdb-search";

/** Type-ahead and "load more" for the search page. The TMDB token stays here; responses are cached per normalized query. */
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "cache-control": status === 200 ? "public, max-age=30, s-maxage=300, stale-while-revalidate=600" : "no-store", ...headers } });

export async function GET(request: Request) {
  if (!searchLimiter.hit(clientIp(request.headers))) return json({ error: "Too many searches. Try again in a minute." }, 429, { "retry-after": "30" });
  const req = parseSearchRequest(new URL(request.url).searchParams);
  if (!req) return json({ error: "Type 2 to 80 characters." }, 400);

  try {
    const { q } = req;
    const t = parseFilters({});
    const today = todayUS();
    if (req.type === "movie") {
      const page = await searchMovies(q, req.page);
      const known = await getKnownMovies(db, page.results.map((m) => m.id), t);
      return json({ q, movies: mergeMovies(page.results, known, today), people: [], page: page.page, totalPages: page.totalPages });
    }
    if (req.type === "tv") {
      if (!TV_ENABLED) return json({ q, movies: [], tv: [], people: [], page: 1, totalPages: 1 });
      const page = await searchTv(q, req.page);
      return json({ q, movies: [], tv: mergeTv(page.results), people: [], page: page.page, totalPages: page.totalPages });
    }
    if (req.type === "person") {
      const page = await searchPeople(q, req.page);
      return json({ q, movies: [], people: page.results, page: page.page, totalPages: page.totalPages });
    }
    const { movies: top, tv, people, peopleFirst, tvFirst } = dropdownGroups(await searchMulti(q), TV_ENABLED);
    const known = await getKnownMovies(db, top.map((m) => m.id), t);
    const body: SearchResponse = { q, movies: mergeMovies(top, known, today), tv: mergeTv(tv), people, peopleFirst, tvFirst };
    return json(body);
  } catch (err) {
    console.error("search failed:", err instanceof Error ? err.message : err);
    return json({ error: "Search is unavailable right now." }, 502);
  }
}
