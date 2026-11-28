import "server-only";
import { cacheLife } from "next/cache";
import { buildFilmography, type FilmographyEntry, type RawMovieCredit } from "./person";

export type Person = {
  id: number;
  name: string;
  /** TMDB's main department: "Acting", "Directing", "Writing"… */
  department: string | null;
  profilePath: string | null;
  birthday: string | null;
  deathday: string | null;
  birthplace: string | null;
  biography: string | null;
  imdbId: string | null;
  instagramId: string | null;
  filmography: FilmographyEntry[];
};

type Raw = {
  id: number;
  name?: string;
  adult?: boolean;
  known_for_department?: string;
  profile_path?: string | null;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  biography?: string;
  imdb_id?: string | null;
  external_ids?: { imdb_id?: string | null; instagram_id?: string | null };
  combined_credits?: { cast?: RawMovieCredit[]; crew?: RawMovieCredit[] };
};

// Handles end up in a link: accept only what an Instagram/IMDb id can look like.
const igOk = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9._]{1,30}$/.test(s);
const imdbOk = (s: unknown): s is string => typeof s === "string" && /^nm\d{5,12}$/.test(s);

/** A person with their movie and TV credits (one TMDB request: `combined_credits`), from TMDB, cached for a day. null: no such (or an adult) person. Other failures throw (and are not cached). */
export async function getPerson(id: number): Promise<Person | null> {
  "use cache";
  cacheLife("days");
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) throw new Error("TMDB_READ_TOKEN is not set");
  const res = await fetch(`https://api.themoviedb.org/3/person/${id}?append_to_response=combined_credits,external_ids&language=en-US`, {
    headers: { Authorization: `Bearer ${token}`, accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`TMDB person ${res.status}`);
  const p = (await res.json()) as Raw;
  if (!p.name || p.adult) return null;
  const imdb = p.external_ids?.imdb_id ?? p.imdb_id;
  const ig = p.external_ids?.instagram_id;
  return {
    id: p.id,
    name: p.name,
    department: p.known_for_department?.trim() || null,
    profilePath: p.profile_path ?? null,
    birthday: p.birthday || null,
    deathday: p.deathday || null,
    birthplace: p.place_of_birth?.trim() || null,
    biography: p.biography?.trim() || null,
    imdbId: imdbOk(imdb) ? imdb : null,
    instagramId: igOk(ig) ? ig : null,
    filmography: buildFilmography(p.combined_credits?.cast, p.combined_credits?.crew),
  };
}
