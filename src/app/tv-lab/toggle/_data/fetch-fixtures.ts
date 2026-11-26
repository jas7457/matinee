/**
 * One-off: fetch TMDB for the three fixture shows and save trimmed JSON next to this file.
 *   pnpm exec tsx --env-file=.env.local src/app/tv-lab/toggle/_data/fetch-fixtures.ts
 * (Not imported by the app: pages read the saved JSON only and never call an API.)
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchPosterPalette } from "../../../../lib/poster-color";

const IDS = [136315, 95396, 107113];
const token = process.env.TMDB_READ_TOKEN!;
const get = async (path: string) => {
  const r = await fetch(`https://api.themoviedb.org/3${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};

type Row = { id: number; name?: string; title?: string; poster_path: string | null; first_air_date?: string; release_date?: string; vote_average: number; vote_count: number };

/** Posters for the browse grids: trending US TV (details + where to watch) and a few current movies. */
async function browse() {
  const tv = ((await get("/trending/tv/week?language=en-US")).results as Row[]).filter((r) => r.poster_path).slice(0, 20);
  const shows = [];
  for (const r of tv) {
    const t = await get(`/tv/${r.id}?append_to_response=watch/providers,content_ratings&language=en-US`);
    const us = t["watch/providers"]?.results?.US ?? {};
    shows.push({
      id: t.id,
      name: t.name,
      posterPath: t.poster_path,
      firstAirDate: t.first_air_date,
      lastAirDate: t.last_air_date,
      status: t.status,
      seasons: t.seasons.filter((s: { season_number: number; episode_count: number }) => s.season_number > 0 && s.episode_count > 0).length,
      genre: t.genres[0]?.name ?? null,
      next: t.next_episode_to_air ? { airDate: t.next_episode_to_air.air_date, season: t.next_episode_to_air.season_number } : null,
      latestSeasonDate: t.seasons.filter((s: { season_number: number; air_date: string | null }) => s.season_number > 0 && s.air_date).map((s: { air_date: string }) => s.air_date).sort().pop() ?? null,
      voteAverage: t.vote_average,
      voteCount: t.vote_count,
      trailerless: true,
      services: [...(us.flatrate ?? []), ...(us.free ?? us.ads ?? [])].slice(0, 3).map((p: { provider_name: string; logo_path: string }) => ({ name: p.provider_name, logoPath: p.logo_path })),
    });
  }
  writeFileSync(join(__dirname, "browse-tv.json"), JSON.stringify(shows, null, 2) + "\n");
  const mv = ((await get("/discover/movie?language=en-US&watch_region=US&with_watch_monetization_types=flatrate&sort_by=popularity.desc&primary_release_date.gte=2026-09-15&vote_count.gte=40")).results as Row[]).filter((r) => r.poster_path).slice(0, 14);
  const movies = [];
  for (const r of mv) {
    const t = await get(`/movie/${r.id}?append_to_response=watch/providers&language=en-US`);
    const us = t["watch/providers"]?.results?.US ?? {};
    movies.push({
      id: t.id,
      title: t.title,
      posterPath: t.poster_path,
      releaseDate: t.release_date,
      runtime: t.runtime,
      genre: t.genres[0]?.name ?? null,
      voteAverage: t.vote_average,
      voteCount: t.vote_count,
      services: [...(us.flatrate ?? []), ...(us.free ?? us.ads ?? [])].slice(0, 3).map((p: { provider_name: string; logo_path: string }) => ({ name: p.provider_name, logoPath: p.logo_path })),
    });
  }
  writeFileSync(join(__dirname, "browse-movies.json"), JSON.stringify(movies, null, 2) + "\n");
  console.log("browse", shows.length, movies.length);
}

async function main() {
await browse();
for (const id of IDS) {
  const t = await get(`/tv/${id}?append_to_response=aggregate_credits,videos,content_ratings,recommendations,watch/providers,external_ids&language=en-US`);
  const trailer = (t.videos?.results ?? []).filter((v: { site: string; type: string }) => v.site === "YouTube" && v.type === "Trailer").sort((a: { published_at: string }, b: { published_at: string }) => b.published_at.localeCompare(a.published_at))[0];
  const us = t["watch/providers"]?.results?.US ?? {};
  const slim = {
    id: t.id,
    name: t.name,
    originalName: t.original_name,
    originalLanguage: t.original_language,
    tagline: t.tagline,
    overview: t.overview,
    status: t.status,
    type: t.type,
    inProduction: t.in_production,
    firstAirDate: t.first_air_date,
    lastAirDate: t.last_air_date,
    numberOfSeasons: t.number_of_seasons,
    numberOfEpisodes: t.number_of_episodes,
    episodeRunTime: t.episode_run_time,
    posterPath: t.poster_path,
    backdropPath: t.backdrop_path,
    genres: t.genres.map((g: { name: string }) => g.name),
    networks: t.networks.map((n: { name: string; logo_path: string | null }) => ({ name: n.name, logoPath: n.logo_path })),
    createdBy: t.created_by.map((c: { id: number; name: string }) => ({ id: c.id, name: c.name })),
    productionCompanies: t.production_companies.slice(0, 3).map((c: { name: string }) => c.name),
    imdbId: t.external_ids?.imdb_id ?? null,
    homepage: t.homepage || null,
    seasons: t.seasons.filter((s: { season_number: number }) => s.season_number > 0).map((s: { season_number: number; episode_count: number; air_date: string | null }) => ({ n: s.season_number, episodes: s.episode_count, airDate: s.air_date })),
    nextEpisodeToAir: t.next_episode_to_air ? { airDate: t.next_episode_to_air.air_date, season: t.next_episode_to_air.season_number, episode: t.next_episode_to_air.episode_number } : null,
    lastEpisodeToAir: t.last_episode_to_air ? { airDate: t.last_episode_to_air.air_date, season: t.last_episode_to_air.season_number, episode: t.last_episode_to_air.episode_number } : null,
    contentRating: (t.content_ratings?.results ?? []).find((r: { iso_3166_1: string }) => r.iso_3166_1 === "US")?.rating ?? null,
    trailerKey: trailer?.key ?? null,
    cast: (t.aggregate_credits?.cast ?? []).slice(0, 12).map((c: { id: number; name: string; roles?: { character: string }[]; profile_path: string | null; total_episode_count: number }) => ({ id: c.id, name: c.name, character: c.roles?.[0]?.character ?? null, profilePath: c.profile_path, episodes: c.total_episode_count })),
    providers: {
      link: us.link ?? null,
      flatrate: (us.flatrate ?? []).map((p: { provider_name: string; logo_path: string }) => ({ name: p.provider_name, logoPath: p.logo_path })),
      free: (us.free ?? us.ads ?? []).map((p: { provider_name: string; logo_path: string }) => ({ name: p.provider_name, logoPath: p.logo_path })),
      rent: (us.rent ?? []).map((p: { provider_name: string; logo_path: string }) => ({ name: p.provider_name, logoPath: p.logo_path })),
      buy: (us.buy ?? []).map((p: { provider_name: string; logo_path: string }) => ({ name: p.provider_name, logoPath: p.logo_path })),
    },
    recommendations: (t.recommendations?.results ?? []).slice(0, 12).map((r: { id: number; name: string; poster_path: string | null; first_air_date: string; genre_ids: number[] }) => ({ id: r.id, name: r.name, posterPath: r.poster_path, year: (r.first_air_date ?? "").slice(0, 4) })),
    palette: await fetchPosterPalette(t.poster_path),
  };
  writeFileSync(join(__dirname, `show-${id}.json`), JSON.stringify(slim, null, 2) + "\n");
  console.log(id, slim.name, slim.status, slim.numberOfSeasons, slim.nextEpisodeToAir, slim.contentRating, slim.networks.map((n: { name: string }) => n.name), slim.providers.flatrate.map((p: { name: string }) => p.name), slim.palette);
}
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
