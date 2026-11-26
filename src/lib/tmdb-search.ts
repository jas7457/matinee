import "server-only";
import { cacheLife } from "next/cache";
import { TV_ENABLED } from "./features";
import { splitMulti, toMovieHit, toPersonHit, toTvHit, type MultiHits, type TmdbMovieHit, type TmdbPersonHit, type TmdbTvHit } from "./search";

type Page<T> = { results: T[]; page: number; totalPages: number; totalResults: number };

async function tmdbSearch(kind: "multi" | "movie" | "tv" | "person", q: string, page: number) {
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) throw new Error("TMDB_READ_TOKEN is not set");
  const url = new URL(`https://api.themoviedb.org/3/search/${kind}`);
  url.searchParams.set("query", q);
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("language", "en-US");
  url.searchParams.set("page", String(page));
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, accept: "application/json" } });
  if (!res.ok) throw new Error(`TMDB search ${res.status}`);
  const j = (await res.json()) as { results?: never[]; page?: number; total_pages?: number; total_results?: number };
  return { raw: j.results ?? [], page: j.page ?? page, totalPages: j.total_pages ?? 1, totalResults: j.total_results ?? 0 };
}

/**
 * The three cached lookups below take the *normalized* query (see normalizeQuery): lowercased here so "Nolan" and "nolan"
 * share one entry. A short cache life keeps popular searches off TMDB without making new movies hard to find.
 */
export async function searchMulti(q: string): Promise<MultiHits> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  return splitMulti((await tmdbSearch("multi", q.toLowerCase(), 1)).raw, q, TV_ENABLED);
}

export async function searchMovies(q: string, page: number): Promise<Page<TmdbMovieHit>> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const r = await tmdbSearch("movie", q.toLowerCase(), page);
  return { results: r.raw.map(toMovieHit).filter((m): m is TmdbMovieHit => !!m), page: r.page, totalPages: r.totalPages, totalResults: r.totalResults };
}

export async function searchTv(q: string, page: number): Promise<Page<TmdbTvHit>> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const r = await tmdbSearch("tv", q.toLowerCase(), page);
  return { results: r.raw.map(toTvHit).filter((t): t is TmdbTvHit => !!t), page: r.page, totalPages: r.totalPages, totalResults: r.totalResults };
}

export async function searchPeople(q: string, page: number): Promise<Page<TmdbPersonHit>> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const r = await tmdbSearch("person", q.toLowerCase(), page);
  return { results: r.raw.map(toPersonHit).filter((p): p is TmdbPersonHit => !!p), page: r.page, totalPages: r.totalPages, totalResults: r.totalResults };
}
