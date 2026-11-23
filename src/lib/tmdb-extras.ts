import "server-only";
import { cacheLife } from "next/cache";

/** Extra details for the movie page, fetched live from TMDB and cached for a day (not stored in our DB). */
export type MovieExtras = {
  tagline: string | null;
  certification: string | null; // US rating, e.g. "PG-13"
  directors: string[];
  writers: string[];
  cast: { id: number; name: string; character: string | null; profilePath: string | null }[];
  trailerKey: string | null; // YouTube video id
  originalLanguage: string | null;
  originalTitle: string | null;
  studios: string[];
  budget: number | null;
  revenue: number | null;
  homepage: string | null;
};

type Raw = {
  tagline?: string;
  original_language?: string;
  original_title?: string;
  title?: string;
  budget?: number;
  revenue?: number;
  homepage?: string;
  production_companies?: { name: string }[];
  credits?: {
    cast?: { id: number; name: string; character?: string; profile_path?: string | null; order?: number }[];
    crew?: { name: string; job?: string; department?: string }[];
  };
  videos?: { results?: { key: string; site: string; type: string; official?: boolean; published_at?: string }[] };
  release_dates?: { results?: { iso_3166_1: string; release_dates: { certification?: string; type: number }[] }[] };
};

export async function getMovieExtras(id: number): Promise<MovieExtras | null> {
  "use cache";
  cacheLife("days");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) return null;
  const res = await fetch(
    `https://api.themoviedb.org/3/movie/${id}?append_to_response=credits,videos,release_dates&language=en-US`,
    { headers: { Authorization: `Bearer ${token}`, accept: "application/json" } },
  );
  if (!res.ok) return null;
  const m = (await res.json()) as Raw;

  const crew = m.credits?.crew ?? [];
  const uniq = (xs: string[]) => [...new Set(xs)];
  const us = m.release_dates?.results?.find((r) => r.iso_3166_1 === "US")?.release_dates ?? [];
  const certification = us.map((r) => r.certification?.trim()).find((c) => !!c) ?? null;
  const yt = (m.videos?.results ?? []).filter((v) => v.site === "YouTube");
  const trailer =
    yt.find((v) => v.type === "Trailer" && v.official) ?? yt.find((v) => v.type === "Trailer") ?? yt.find((v) => v.type === "Teaser");

  return {
    tagline: m.tagline?.trim() || null,
    certification,
    directors: uniq(crew.filter((c) => c.job === "Director").map((c) => c.name)),
    writers: uniq(crew.filter((c) => c.department === "Writing").map((c) => c.name)).slice(0, 4),
    cast: (m.credits?.cast ?? [])
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
      .slice(0, 12)
      .map((c) => ({ id: c.id, name: c.name, character: c.character?.trim() || null, profilePath: c.profile_path ?? null })),
    trailerKey: trailer?.key ?? null,
    originalLanguage: m.original_language ?? null,
    originalTitle: m.original_title && m.original_title !== m.title ? m.original_title : null,
    studios: (m.production_companies ?? []).slice(0, 3).map((c) => c.name),
    budget: m.budget || null,
    revenue: m.revenue || null,
    homepage: m.homepage || null,
  };
}
