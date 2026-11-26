/**
 * One-off: builds the static fixtures for the tv-lab "tabs" mockup from TMDB.
 *   pnpm exec tsx --env-file=.env.local src/app/tv-lab/tabs/_data/fetch-fixtures.ts
 * Writes shows.json (full detail for the three show pages), browse.json (TV grid) and movies.json (movie-side grid).
 * Nothing here runs at request time.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchPosterPalette } from "@/lib/poster-color";

const TOKEN = process.env.TMDB_READ_TOKEN;
if (!TOKEN) throw new Error("TMDB_READ_TOKEN missing");
const OUT = join(process.cwd(), "src/app/tv-lab/tabs/_data");

async function tmdb<T = any>(path: string): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await fetch(`https://api.themoviedb.org/3${path}`, { headers: { Authorization: `Bearer ${TOKEN}`, accept: "application/json" } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

const DETAIL_IDS = [136315, 95396, 117488]; // The Bear, Severance, Yellowjackets

async function providers(kind: "tv" | "movie", id: number) {
  const p = await tmdb(`/${kind}/${id}/watch/providers`).catch(() => null);
  const us = p?.results?.US ?? {};
  const pick = (a: any[] | undefined, type: string) => (a ?? []).slice(0, 4).map((x) => ({ id: x.provider_id, name: x.provider_name, logo: x.logo_path, type })); // eslint-disable-line @typescript-eslint/no-explicit-any
  return [...pick(us.flatrate, "stream"), ...pick(us.free, "free"), ...pick(us.ads, "free"), ...pick(us.rent, "rent"), ...pick(us.buy, "buy")];
}

async function detail(id: number) {
  const d = await tmdb(`/tv/${id}?append_to_response=content_ratings,aggregate_credits,videos,recommendations,external_ids`);
  const rating = d.content_ratings?.results?.find((r: any) => r.iso_3166_1 === "US")?.rating ?? null; // eslint-disable-line @typescript-eslint/no-explicit-any
  const trailer = (d.videos?.results ?? []).find((v: any) => v.site === "YouTube" && v.type === "Trailer" && v.official) ?? (d.videos?.results ?? []).find((v: any) => v.site === "YouTube" && v.type === "Trailer"); // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    id: d.id,
    name: d.name,
    originalName: d.original_name,
    tagline: d.tagline,
    overview: d.overview,
    posterPath: d.poster_path,
    backdropPath: d.backdrop_path,
    firstAirDate: d.first_air_date,
    lastAirDate: d.last_air_date,
    status: d.status,
    inProduction: d.in_production,
    seasons: d.number_of_seasons,
    episodes: d.number_of_episodes,
    episodeRunTime: d.episode_run_time?.length ? d.episode_run_time : d.last_episode_to_air?.runtime ? [d.last_episode_to_air.runtime] : [],
    networks: (d.networks ?? []).map((n: any) => ({ id: n.id, name: n.name, logo: n.logo_path })), // eslint-disable-line @typescript-eslint/no-explicit-any
    createdBy: (d.created_by ?? []).map((c: any) => ({ id: c.id, name: c.name })), // eslint-disable-line @typescript-eslint/no-explicit-any
    genres: (d.genres ?? []).map((g: any) => g.name), // eslint-disable-line @typescript-eslint/no-explicit-any
    originalLanguage: d.original_language,
    homepage: d.homepage,
    imdbId: d.external_ids?.imdb_id ?? null,
    contentRating: rating,
    seasonList: (d.seasons ?? []).filter((s: any) => s.season_number > 0).map((s: any) => ({ n: s.season_number, airDate: s.air_date, episodes: s.episode_count })), // eslint-disable-line @typescript-eslint/no-explicit-any
    lastEpisode: d.last_episode_to_air ? { airDate: d.last_episode_to_air.air_date, season: d.last_episode_to_air.season_number } : null,
    nextEpisode: d.next_episode_to_air ? { airDate: d.next_episode_to_air.air_date, season: d.next_episode_to_air.season_number, episode: d.next_episode_to_air.episode_number } : null,
    trailerKey: trailer?.key ?? null,
    cast: (d.aggregate_credits?.cast ?? []).slice(0, 12).map((c: any) => ({ id: c.id, name: c.name, profilePath: c.profile_path, character: c.roles?.[0]?.character ?? "", episodes: c.total_episode_count })), // eslint-disable-line @typescript-eslint/no-explicit-any
    recommendations: (d.recommendations?.results ?? []).filter((r: any) => r.poster_path).slice(0, 10).map((r: any) => ({ id: r.id, name: r.name, posterPath: r.poster_path, firstAirDate: r.first_air_date, voteAverage: r.vote_average })), // eslint-disable-line @typescript-eslint/no-explicit-any
    palette: await fetchPosterPalette(d.poster_path),
    where: await providers("tv", id),
  };
}

async function gridShows() {
  const seen = new Set<number>();
  const rows: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const path of ["/tv/popular?language=en-US&page=1", "/trending/tv/week?language=en-US", "/tv/top_rated?language=en-US", "/tv/on_the_air?language=en-US"]) {
    const r = await tmdb(path);
    for (const s of r.results) {
      if (seen.has(s.id) || !s.poster_path || s.original_language !== "en" || s.vote_count < 300) continue;
      seen.add(s.id);
      rows.push(s);
    }
  }
  const picked = rows.slice(0, 30);
  const genres = await tmdb("/genre/tv/list");
  const gname = new Map<number, string>(genres.genres.map((g: any) => [g.id, g.name])); // eslint-disable-line @typescript-eslint/no-explicit-any
  const out = [];
  for (const s of picked) {
    const d = await tmdb(`/tv/${s.id}`);
    out.push({
      id: s.id,
      name: s.name,
      posterPath: s.poster_path,
      firstAirDate: s.first_air_date,
      lastAirDate: d.last_air_date,
      status: d.status,
      seasons: d.number_of_seasons,
      nextAirDate: d.next_episode_to_air?.air_date ?? null,
      latestSeasonAir: d.seasons?.filter((x: any) => x.season_number > 0 && x.air_date).at(-1)?.air_date ?? null, // eslint-disable-line @typescript-eslint/no-explicit-any
      genre: gname.get(s.genre_ids?.[0]) ?? null,
      voteAverage: s.vote_average,
      voteCount: s.vote_count,
      where: await providers("tv", s.id),
    });
  }
  return out;
}

const HOME_IDS = [693134, 1064213, 1096197, 933260, 1233413, 402431, 872585, 666277, 929590, 426063, 974576, 549509];

async function gridMovies() {
  const genres = await tmdb("/genre/movie/list");
  const gname = new Map<number, string>(genres.genres.map((g: any) => [g.id, g.name])); // eslint-disable-line @typescript-eslint/no-explicit-any
  const row = async (m: any) => ({ id: m.id, title: m.title, posterPath: m.poster_path, releaseDate: m.release_date, genre: gname.get(m.genre_ids?.[0] ?? m.genres?.[0]?.id) ?? null, voteAverage: m.vote_average, voteCount: m.vote_count, where: await providers("movie", m.id) }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const home = [];
  for (const id of HOME_IDS) home.push(await row(await tmdb(`/movie/${id}`)));
  const np = await tmdb("/movie/now_playing?language=en-US&region=US&page=1");
  const theaters = [];
  for (const m of np.results.filter((x: any) => x.poster_path && x.original_language === "en").slice(0, 12)) theaters.push(await row(m)); // eslint-disable-line @typescript-eslint/no-explicit-any
  return { home, theaters };
}

async function main() {
  const shows = [];
  for (const id of DETAIL_IDS) shows.push(await detail(id));
  writeFileSync(join(OUT, "shows.json"), JSON.stringify(shows, null, 1));
  writeFileSync(join(OUT, "browse.json"), JSON.stringify(await gridShows(), null, 1));
  writeFileSync(join(OUT, "movies.json"), JSON.stringify(await gridMovies(), null, 1));
  console.log("done");
}

main();
