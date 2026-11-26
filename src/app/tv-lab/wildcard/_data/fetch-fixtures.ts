/**
 * One-off: builds the static fixtures this mockup runs on (the pages never call an API).
 *   pnpm exec tsx --env-file=.env.local src/app/tv-lab/wildcard/_data/fetch-fixtures.ts
 * TMDB only. Scores are hard-coded below (plausible, not real).
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchPosterPalette } from "../../../../lib/poster-color";

const here = dirname(fileURLToPath(import.meta.url));
const T = process.env.TMDB_READ_TOKEN!;
const get = async (path: string) => {
  const r = await fetch(`https://api.themoviedb.org/3${path}`, { headers: { Authorization: `Bearer ${T}` } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};

const FULL = [136315, 95396, 107113]; // The Bear, Severance, Only Murders in the Building
const CATALOG = [136315, 95396, 107113, 95480, 126308, 83867, 111803, 125935, 100088, 76331, 97546, 106379, 108978, 124101, 250307, 125988, 94605, 249042];
const MOVIES = [1233413, 937287, 693134, 1064213, 549509, 402431, 426063, 974576, 661539, 986056, 1084199, 1241982];

type Prov = { name: string; logoPath: string | null };
const NOISE = /Amazon Channel|with Ads|Spectrum|YouTube TV|fuboTV|Premium Plus|Roku Premium|Standard/i;
const flat = (p: { flatrate?: { provider_name: string; logo_path: string }[] } | undefined): Prov[] =>
  (p?.flatrate ?? []).filter((x) => !NOISE.test(x.provider_name)).slice(0, 3).map((x) => ({ name: x.provider_name, logoPath: x.logo_path }));

async function main() {
  const shows: Record<number, unknown> = {};
  for (const id of CATALOG) {
    const d = await get(`/tv/${id}?append_to_response=aggregate_credits,content_ratings,videos,recommendations,watch/providers,external_ids`);
    const palette = await fetchPosterPalette(d.poster_path).catch(() => null);
    const us = d["watch/providers"]?.results?.US;
    const rating = d.content_ratings?.results?.find((c: { iso_3166_1: string }) => c.iso_3166_1 === "US")?.rating ?? null;
    const trailer = d.videos?.results?.find((v: { site: string; type: string }) => v.site === "YouTube" && v.type === "Trailer") ?? d.videos?.results?.find((v: { site: string }) => v.site === "YouTube");
    shows[id] = {
      id,
      name: d.name,
      tagline: d.tagline || null,
      overview: d.overview,
      posterPath: d.poster_path,
      backdropPath: d.backdrop_path,
      palette,
      firstAirDate: d.first_air_date,
      lastAirDate: d.last_air_date,
      status: d.status,
      inProduction: d.in_production,
      seasons: d.number_of_seasons,
      episodes: d.number_of_episodes,
      runtime: d.episode_run_time?.[0] ?? d.last_episode_to_air?.runtime ?? null,
      networks: (d.networks ?? []).map((n: { name: string }) => n.name),
      genres: (d.genres ?? []).map((g: { name: string }) => g.name),
      creators: (d.created_by ?? []).map((c: { id: number; name: string }) => ({ id: c.id, name: c.name })),
      language: d.original_language,
      certification: rating,
      nextEpisode: d.next_episode_to_air ? { airDate: d.next_episode_to_air.air_date, season: d.next_episode_to_air.season_number, episode: d.next_episode_to_air.episode_number } : null,
      lastEpisode: d.last_episode_to_air ? { airDate: d.last_episode_to_air.air_date, season: d.last_episode_to_air.season_number, episode: d.last_episode_to_air.episode_number } : null,
      seasonList: (d.seasons ?? []).filter((s: { season_number: number }) => s.season_number > 0).map((s: { season_number: number; air_date: string | null; episode_count: number }) => ({ n: s.season_number, airDate: s.air_date, episodes: s.episode_count })),
      imdbId: d.external_ids?.imdb_id ?? null,
      homepage: d.homepage || null,
      trailerKey: trailer?.key ?? null,
      providers: flat(us),
      providerAll: {
        stream: (us?.flatrate ?? []).filter((x: { provider_name: string }) => !NOISE.test(x.provider_name)).map((x: { provider_name: string; logo_path: string }) => ({ name: x.provider_name, logoPath: x.logo_path })),
        buy: (us?.buy ?? []).slice(0, 3).map((x: { provider_name: string; logo_path: string }) => ({ name: x.provider_name, logoPath: x.logo_path })),
      },
      cast: FULL.includes(id)
        ? (d.aggregate_credits?.cast ?? []).slice(0, 12).map((c: { id: number; name: string; profile_path: string | null; roles: { character: string; episode_count: number }[]; total_episode_count: number }) => ({
            id: c.id,
            name: c.name,
            profilePath: c.profile_path,
            character: c.roles?.[0]?.character ?? null,
            episodes: c.total_episode_count,
          }))
        : [],
    };
    console.log(id, d.name, d.status, d.number_of_seasons, rating, us ? flat(us).map((p) => p.name).join("/") : "-");
  }
  writeFileSync(join(here, "shows.json"), JSON.stringify(shows, null, 1));

  const movies: Record<number, unknown> = {};
  for (const id of MOVIES) {
    const d = await get(`/movie/${id}?append_to_response=watch/providers`);
    const palette = await fetchPosterPalette(d.poster_path).catch(() => null);
    movies[id] = { id, title: d.title, posterPath: d.poster_path, color: palette?.dominant ?? null, releaseDate: d.release_date, runtime: d.runtime, genre: d.genres?.[0]?.name ?? null, providers: flat(d["watch/providers"]?.results?.US) };
    console.log(id, d.title);
  }
  writeFileSync(join(here, "movies.json"), JSON.stringify(movies, null, 1));
}
main();
