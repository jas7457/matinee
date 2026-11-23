import "server-only";
import { cacheLife } from "next/cache";
import { pickTrailerKey, type TmdbVideo } from "./trailer";

/** One movie's YouTube trailer key (null if none), fetched from TMDB and cached for a day. Null on any failure. */
async function getTrailerKey(id: number): Promise<string | null> {
  "use cache";
  cacheLife("days");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(`https://api.themoviedb.org/3/movie/${id}/videos?language=en-US`, { headers: { Authorization: `Bearer ${token}`, accept: "application/json" } });
    if (!res.ok) return null;
    const j = (await res.json()) as { results?: TmdbVideo[] };
    return pickTrailerKey(j.results);
  } catch {
    return null;
  }
}

/** Trailer keys for a few movies (the "New this week" rail): movie id → key, only for those that have one. */
export async function getTrailerKeys(ids: number[]): Promise<Record<number, string>> {
  const keys = await Promise.all(ids.map((id) => getTrailerKey(id)));
  return Object.fromEntries(ids.flatMap((id, i) => (keys[i] ? [[id, keys[i]]] : [])));
}
