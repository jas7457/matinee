import "server-only";
import { cacheLife } from "next/cache";
import { pickTrailerKey } from "./trailer";

/** What the TV page shows that isn't stored in our DB: cast with episode counts, studios, official site. Fetched live from TMDB, cached a day. */
export type ShowExtras = {
  cast: { id: number; name: string; character: string | null; profilePath: string | null; episodes: number | null }[];
  studios: string[];
  homepage: string | null;
  /** A trailer for shows whose stored key is missing. */
  trailerKey: string | null;
};

type Raw = {
  homepage?: string;
  production_companies?: { name: string }[];
  aggregate_credits?: {
    cast?: { id: number; name: string; profile_path?: string | null; order?: number; total_episode_count?: number; roles?: { character?: string; episode_count?: number }[] }[];
  };
  videos?: { results?: { key: string; site: string; type: string; official?: boolean; published_at?: string }[] };
};

/** The top roles of a person, e.g. "Carmy" (most episodes first). Several roles read "Carmy / Chef". */
function character(roles: { character?: string; episode_count?: number }[] | undefined): string | null {
  const names = [...(roles ?? [])].sort((a, b) => (b.episode_count ?? 0) - (a.episode_count ?? 0)).map((r) => r.character?.trim()).filter((c): c is string => !!c);
  return [...new Set(names)].slice(0, 2).join(" / ") || null;
}

export function parseShowExtras(m: Raw): ShowExtras {
  return {
    cast: (m.aggregate_credits?.cast ?? [])
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
      .slice(0, 12)
      .map((c) => ({ id: c.id, name: c.name, character: character(c.roles), profilePath: c.profile_path ?? null, episodes: c.total_episode_count ?? null })),
    studios: (m.production_companies ?? []).slice(0, 3).map((c) => c.name),
    homepage: m.homepage || null,
    trailerKey: pickTrailerKey(m.videos?.results),
  };
}

export async function getShowExtras(id: number): Promise<ShowExtras | null> {
  "use cache";
  cacheLife("days");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return null;
  const res = await fetch(`https://api.themoviedb.org/3/tv/${id}?append_to_response=aggregate_credits,videos,content_ratings,external_ids&language=en-US`, {
    headers: { Authorization: `Bearer ${token}`, accept: "application/json" },
  });
  if (!res.ok) return null;
  return parseShowExtras((await res.json()) as Raw);
}
