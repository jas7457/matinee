import "server-only";
import { cacheLife } from "next/cache";
import { allCountries, tmdbRegion } from "./countries";
import { pickTrailerKey } from "./trailer";

/** Extra details for the movie page, fetched live from TMDB and cached for a day (not stored in our DB). */
export type MovieExtras = {
  tagline: string | null;
  certification: string | null; // US rating, e.g. "PG-13"
  /** The same for every country we know ("US": "PG-13", "CA": "14A"), so one cached entry per movie serves every viewer; the page picks theirs. */
  certifications: Record<string, string>;
  directors: { id: number; name: string }[];
  writers: { id: number; name: string }[];
  cast: { id: number; name: string; character: string | null; profilePath: string | null }[];
  trailerKey: string | null; // YouTube video id
  originalLanguage: string | null;
  originalTitle: string | null;
  studios: string[];
  budget: number | null;
  revenue: number | null;
  /** TMDB's own release date (earliest worldwide): the only date an unreleased movie may have. */
  releaseDate: string | null;
  /** The series (TMDB collection) it belongs to, straight from TMDB (so a movie we haven't re-checked yet still shows it). */
  collectionId: number | null;
};

type Raw = {
  tagline?: string;
  original_language?: string;
  original_title?: string;
  title?: string;
  budget?: number;
  revenue?: number;
  release_date?: string;
  belongs_to_collection?: { id?: number } | null;
  production_companies?: { name: string }[];
  credits?: {
    cast?: { id: number; name: string; character?: string; profile_path?: string | null; order?: number }[];
    crew?: { id: number; name: string; job?: string; department?: string }[];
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
  const uniq = (xs: { id: number; name: string }[]) => [...new Map(xs.map((x) => [x.id, x])).values()];
  const person = (c: { id: number; name: string }) => ({ id: c.id, name: c.name });
  const us = m.release_dates?.results?.find((r) => r.iso_3166_1 === "US")?.release_dates ?? [];
  const certification = us.map((r) => r.certification?.trim()).find((c) => !!c) ?? null;
  const certifications: Record<string, string> = {};
  for (const c of allCountries()) {
    const cert = m.release_dates?.results?.find((r) => r.iso_3166_1 === tmdbRegion(c))?.release_dates?.map((r) => r.certification?.trim()).find((x) => !!x);
    if (cert) certifications[c] = cert;
  }
  return {
    tagline: m.tagline?.trim() || null,
    certification,
    certifications,
    directors: uniq(crew.filter((c) => c.job === "Director").map(person)),
    writers: uniq(crew.filter((c) => c.department === "Writing").map(person)).slice(0, 4),
    cast: (m.credits?.cast ?? [])
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
      .slice(0, 12)
      .map((c) => ({ id: c.id, name: c.name, character: c.character?.trim() || null, profilePath: c.profile_path ?? null })),
    trailerKey: pickTrailerKey(m.videos?.results),
    originalLanguage: m.original_language ?? null,
    originalTitle: m.original_title && m.original_title !== m.title ? m.original_title : null,
    studios: (m.production_companies ?? []).slice(0, 3).map((c) => c.name),
    budget: m.budget || null,
    revenue: m.revenue || null,
    collectionId: typeof m.belongs_to_collection?.id === "number" ? m.belongs_to_collection.id : null,
    releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(m.release_date ?? "") ? m.release_date! : null,
  };
}
