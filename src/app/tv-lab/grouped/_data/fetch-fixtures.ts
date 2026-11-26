/**
 * One-off: saves TMDB /tv/{id} responses (trimmed) + the poster palette as JSON fixtures, so the lab pages never call an API.
 *   pnpm exec tsx --env-file=.env.local src/app/tv-lab/grouped/_data/fetch-fixtures.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchPosterPalette } from "@/lib/poster-color";

const IDS = [136315, 95396, 95480]; // The Bear, Severance, Slow Horses
const dir = join(process.cwd(), "src/app/tv-lab/grouped/_data/fixtures");
mkdirSync(dir, { recursive: true });

async function tmdb(path: string) {
  const res = await fetch(`https://api.themoviedb.org/3${path}`, { headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function main() {
for (const id of IDS) {
  const s = await tmdb(`/tv/${id}?language=en-US&append_to_response=aggregate_credits,videos,content_ratings,recommendations,watch/providers,external_ids`);
  s.aggregate_credits = { cast: (s.aggregate_credits?.cast ?? []).slice(0, 12) };
  s.recommendations = { results: (s.recommendations?.results ?? []).slice(0, 12) };
  s.videos = { results: (s.videos?.results ?? []).filter((v: { site: string }) => v.site === "YouTube").slice(0, 8) };
  s["watch/providers"] = { results: { US: s["watch/providers"]?.results?.US ?? null } };
  s.content_ratings = { results: (s.content_ratings?.results ?? []).filter((r: { iso_3166_1: string }) => r.iso_3166_1 === "US") };
  delete s.production_companies;
  const palette = await fetchPosterPalette(s.poster_path);
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({ tmdb: s, palette }, null, 1));
  console.log(id, s.name, s.status, s.number_of_seasons, "seasons", palette);
}

  // A few posters for the movie side of the nav demo.
  const t = await tmdb("/trending/movie/week?language=en-US");
  const movies = t.results.filter((m: { poster_path: string | null }) => m.poster_path).slice(0, 14).map((m: { id: number; title: string; poster_path: string; release_date: string; vote_average: number; vote_count: number; genre_ids: number[] }) => ({ id: m.id, title: m.title, posterPath: m.poster_path, releaseDate: m.release_date, voteAverage: m.vote_average, voteCount: m.vote_count }));
  writeFileSync(join(dir, "movies.json"), JSON.stringify(movies, null, 1));
  console.log(movies.length, "movies");
}
void main();
