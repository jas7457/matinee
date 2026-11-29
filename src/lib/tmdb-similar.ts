import "server-only";
import { cacheLife } from "next/cache";

type Related = { recommended: number[]; similar: number[] };
const NONE: Related = { recommended: [], similar: [] };

/** Per-request ceiling for the TMDB calls here (a slow TMDB must not hold a page or fill the cache with nothing). */
export const TMDB_TIMEOUT_MS = 3000;

/**
 * TMDB's recommended + similar ids for a movie. THROWS on any failure (timeout, network, non-2xx, bad JSON): it runs inside a `use cache`
 * function, and a thrown error is not cached, so a TMDB hiccup is never remembered for a day. `fetchFn` is for tests.
 */
export async function fetchRelatedIds(id: number, token: string, fetchFn: typeof fetch = fetch): Promise<Related> {
  const get = async (path: string): Promise<number[]> => {
    const res = await fetchFn(`https://api.themoviedb.org/3/movie/${id}/${path}?language=en-US&page=1`, {
      headers: { Authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`TMDB ${path} ${res.status}`);
    const j = (await res.json()) as { results?: { id: number }[] };
    return (j.results ?? []).map((r) => r.id);
  };
  const [recommended, similar] = await Promise.all([get("recommendations"), get("similar")]);
  return { recommended, similar };
}

/** Cached for a day; throws when TMDB failed (nothing is cached then). No token = empty (cached: it won't change without a deploy). */
export async function getTmdbRelatedIdsStrict(id: number): Promise<Related> {
  "use cache";
  cacheLife("days");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return NONE;
  return fetchRelatedIds(id, token);
}

/** TMDB's recommended + similar movie ids for a movie (best first), cached for a day. Empty on any failure (and then not cached). */
export async function getTmdbRelatedIds(id: number): Promise<Related> {
  try {
    return await getTmdbRelatedIdsStrict(id);
  } catch {
    return NONE;
  }
}
