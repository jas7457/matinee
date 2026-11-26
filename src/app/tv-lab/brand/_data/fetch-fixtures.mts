/**
 * One-off: fetch the TV fixtures from TMDB and write `shows.json` (3 full show pages) and `browse.json` (poster cards).
 * Run: `pnpm tsx --env-file=.env.local src/app/tv-lab/brand/_data/fetch-fixtures.mts`
 * The pages never call an API: they read these files.
 */
import { writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decode as decodeJpeg } from "jpeg-js";
import { posterPalette } from "../../../../lib/poster-color";

const TOKEN = process.env.TMDB_READ_TOKEN;
if (!TOKEN) throw new Error("TMDB_READ_TOKEN missing");
const API = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const here = dirname(fileURLToPath(import.meta.url)) + "/";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function tmdb(path: string): Promise<any> {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

async function palette(posterPath: string | null) {
  if (!posterPath) return null;
  const buf = Buffer.from(await (await fetch(`${IMG}/w92${posterPath}`)).arrayBuffer());
  const img = decodeJpeg(buf, { useTArray: true });
  return posterPalette(img.data);
}

const FULL = [136315, 95396, 114461];
const BROWSE = [136315, 95396, 114461, 95480, 126308, 83867, 100088, 106379, 125935, 111803, 97546, 94997, 202411, 119051, 76331, 82856];

const shows: any[] = [];
for (const id of FULL) {
  const d = await tmdb(`/tv/${id}?append_to_response=aggregate_credits,videos,recommendations,content_ratings,watch/providers,external_ids`);
  const us = d["watch/providers"]?.results?.US ?? {};
  const trailer = d.videos.results.filter((v: any) => v.site === "YouTube").sort((a: any, b: any) => Number(b.type === "Trailer") - Number(a.type === "Trailer") || Number(b.official) - Number(a.official))[0];
  const seasons = d.seasons.filter((s: any) => s.season_number > 0).map((s: any) => ({ number: s.season_number, airDate: s.air_date, episodes: s.episode_count }));
  const runtimes: number[] = [d.last_episode_to_air?.runtime, ...d.episode_run_time].filter(Boolean);
  const recs = await Promise.all(
    d.recommendations.results.slice(0, 8).map(async (r: any) => ({ id: r.id, name: r.name, posterPath: r.poster_path, firstAirDate: r.first_air_date, vote: r.vote_average, palette: await palette(r.poster_path) })),
  );
  shows.push({
    id: d.id,
    name: d.name,
    tagline: d.tagline || null,
    overview: d.overview,
    posterPath: d.poster_path,
    backdropPath: d.backdrop_path,
    palette: await palette(d.poster_path),
    firstAirDate: d.first_air_date,
    lastAirDate: d.last_air_date,
    status: d.status,
    inProduction: d.in_production,
    seasons,
    episodeCount: d.number_of_episodes,
    episodeRuntime: runtimes[0] ?? null,
    networks: d.networks.map((n: any) => ({ id: n.id, name: n.name, logoPath: n.logo_path })),
    creators: d.created_by.map((c: any) => ({ id: c.id, name: c.name })),
    genres: d.genres.map((g: any) => g.name),
    originalLanguage: d.original_language,
    originalName: d.original_name,
    certification: d.content_ratings.results.find((r: any) => r.iso_3166_1 === "US")?.rating ?? null,
    nextEpisode: d.next_episode_to_air ? { airDate: d.next_episode_to_air.air_date, season: d.next_episode_to_air.season_number, episode: d.next_episode_to_air.episode_number } : null,
    lastEpisode: d.last_episode_to_air ? { airDate: d.last_episode_to_air.air_date, season: d.last_episode_to_air.season_number, episode: d.last_episode_to_air.episode_number, type: d.last_episode_to_air.episode_type } : null,
    imdbId: d.external_ids?.imdb_id ?? null,
    homepage: d.homepage || null,
    trailerKey: trailer?.key ?? null,
    cast: d.aggregate_credits.cast.slice(0, 12).map((c: any) => ({ id: c.id, name: c.name, character: c.roles?.[0]?.character ?? null, episodes: c.total_episode_count, profilePath: c.profile_path })),
    where: {
      link: us.link ?? null,
      flatrate: (us.flatrate ?? []).map((p: any) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path })),
      free: (us.free ?? us.ads ?? []).map((p: any) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path })),
      rent: (us.rent ?? []).map((p: any) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path })),
      buy: (us.buy ?? []).map((p: any) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path })),
    },
    recommendations: recs,
  });
}
writeFileSync(`${here}shows.json`, JSON.stringify(shows, null, 2) + "\n");

const seen = new Set<number>();
const browse: any[] = [];
for (const id of BROWSE) {
  if (seen.has(id)) continue;
  seen.add(id);
  const d = await tmdb(`/tv/${id}?append_to_response=content_ratings,watch/providers`);
  const us = d["watch/providers"]?.results?.US ?? {};
  browse.push({
    id: d.id,
    name: d.name,
    posterPath: d.poster_path,
    backdropPath: d.backdrop_path,
    firstAirDate: d.first_air_date,
    lastAirDate: d.last_air_date,
    status: d.status,
    seasons: d.number_of_seasons,
    genre: d.genres[0]?.name ?? null,
    network: d.networks[0]?.name ?? null,
    nextEpisode: d.next_episode_to_air ? { airDate: d.next_episode_to_air.air_date, season: d.next_episode_to_air.season_number, episode: d.next_episode_to_air.episode_number } : null,
    color: (await palette(d.poster_path))?.dominant ?? null,
    services: (us.flatrate ?? []).slice(0, 3).map((p: any) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path })),
  });
}
writeFileSync(`${here}browse.json`, JSON.stringify(browse, null, 2) + "\n");

// A few movies for the movie side of the demo (static; the real page reads the database).
const MOVIES = (await tmdb("/discover/movie?watch_region=US&with_watch_monetization_types=flatrate&primary_release_date.gte=2025-06-01&with_original_language=en&vote_count.gte=300&sort_by=popularity.desc")).results.filter((m: any) => m.poster_path && !m.adult).slice(0, 12).map((m: any) => m.id);
const movies: any[] = [];
for (const id of MOVIES) {
  try {
    const d = await tmdb(`/movie/${id}?append_to_response=watch/providers`);
    const us = d["watch/providers"]?.results?.US ?? {};
    movies.push({
      id: d.id,
      title: d.title,
      posterPath: d.poster_path,
      releaseDate: d.release_date,
      runtime: d.runtime,
      genre: d.genres[0]?.name ?? null,
      color: (await palette(d.poster_path))?.dominant ?? null,
      services: (us.flatrate ?? us.rent ?? []).slice(0, 3).map((p: any) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path })),
    });
  } catch (e) {
    console.warn("skip movie", id, String(e));
  }
}
writeFileSync(`${here}movies.json`, JSON.stringify(movies, null, 2) + "\n");
console.log(shows.length, "shows", browse.length, "browse", movies.length, "movies");
