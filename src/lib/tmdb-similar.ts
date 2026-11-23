import "server-only";
import { cacheLife } from "next/cache";

/** TMDB's recommended + similar movie ids for a movie (best first), cached for a day. Empty on any failure. */
export async function getTmdbRelatedIds(id: number): Promise<{ recommended: number[]; similar: number[] }> {
  "use cache";
  cacheLife("days");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return { recommended: [], similar: [] };
  const get = async (path: string): Promise<number[]> => {
    try {
      const res = await fetch(`https://api.themoviedb.org/3/movie/${id}/${path}?language=en-US&page=1`, {
        headers: { Authorization: `Bearer ${token}`, accept: "application/json" },
      });
      if (!res.ok) return [];
      const j = (await res.json()) as { results?: { id: number }[] };
      return (j.results ?? []).map((r) => r.id);
    } catch {
      return [];
    }
  };
  const [recommended, similar] = await Promise.all([get("recommendations"), get("similar")]);
  return { recommended, similar };
}
