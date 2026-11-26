/**
 * Static show fixtures for the lab (TMDB /tv/{id} saved once by fetch-fixtures.ts; no API call at request time).
 * Show-level scores, direct watch links, "typical runtime" and the Slow Horses next-season date are hard-coded mock values.
 */
import type { PosterPalette } from "@/lib/poster-color";
import bear from "./fixtures/136315.json";
import severance from "./fixtures/95396.json";
import horses from "./fixtures/95480.json";
import movieFixture from "./fixtures/movies.json";

type Tmdb = (typeof bear)["tmdb"];
type Fixture = { tmdb: Tmdb; palette: PosterPalette | null };
// The three JSON files have slightly different shapes (optional fields); the lab only reads what exists on all of them.
const FIX = { 136315: bear, 95396: severance, 95480: horses } as unknown as Record<number, Fixture>;

/** The day the fixtures were fetched. Static pages can't read the clock (cacheComponents), so "next season" lines are computed against this day. */
export const AS_OF = "2026-11-26";

export const SHOW_IDS = [136315, 95396, 95480] as const;

export type Score = { value: number | null; count: number | null; faded: boolean };
export type Offer = { key: string; name: string; logoPath: string | null; url: string; direct: boolean; type: "stream" | "free" | "rent" | "buy" };

export type Show = {
  id: number;
  name: string;
  tagline: string | null;
  overview: string;
  /** Start year and end year ("present" when still running). */
  years: { start: string; end: string | null };
  status: "Returning Series" | "Ended" | "Canceled" | "In Production";
  seasons: number;
  episodes: number;
  /** Typical episode length in minutes. */
  runtime: number | null;
  networks: string[];
  creators: { id: number; name: string }[];
  contentRating: string | null;
  genres: string[];
  posterPath: string | null;
  backdropPath: string | null;
  palette: PosterPalette | null;
  trailerKey: string | null;
  cast: { id: number; name: string; character: string; profilePath: string | null; episodes: number }[];
  firstAirDate: string;
  latestSeason: { number: number; airDate: string } | null;
  /** Announced next season or episode. */
  next: { season: number; episode: number; airDate: string } | null;
  /** In production, no date yet. */
  nextSeasonNumber: number | null;
  scores: { tomatometer: Score; popcornmeter: Score; imdb: Score; metacritic: { value: number; count: number }; tmdb: { value: number; count: number } };
  where: Offer[];
  similar: BrowseShow[];
  imdbId: string | null;
  rtPath: string;
  homepage: string | null;
  originalLanguage: string;
  originalName: string;
};

const sc = (value: number, count: number): Score => ({ value, count, faded: false });

/** Hard-coded, plausible show-level scores (what MDBList would return) and direct links (what Streaming Availability would return). */
const MOCK: Record<number, { scores: Show["scores"]; where: Offer[]; typicalRuntime: number; rtPath: string; next?: Show["next"]; creators?: Show["creators"] }> = {
  136315: {
    scores: { tomatometer: sc(93, 470), popcornmeter: sc(79, 10000), imdb: sc(8.5, 330000), metacritic: { value: 83, count: 52 }, tmdb: { value: 82, count: 2063 } },
    typicalRuntime: 38,
    rtPath: "/tv/the_bear",
    where: [
      { key: "hulu", name: "Hulu", logoPath: "/44uAnmSqvA4yBOdbPWN8YgQHjWm.png", url: "https://www.hulu.com/series/the-bear-6b1f2f0a-3c1b-4c5c-8f0e-6d1b5f4c2a7d", direct: true, type: "stream" },
      { key: "disney-plus", name: "Disney+", logoPath: "/5eZ872CghnHFLB1j8grszbrx0dx.png", url: "https://www.disneyplus.com/browse/entity-b0d2b1d1-0d2a-4b1a-9c1e-2b6a0c1d7e11", direct: true, type: "stream" },
      { key: "amazon-video", name: "Prime Video", logoPath: "/gMZdpavHmxFNnLpMHwVxfqeux2g.png", url: "https://www.themoviedb.org/tv/136315-the-bear/watch?locale=US", direct: false, type: "buy" },
    ],
  },
  95396: {
    scores: { tomatometer: sc(97, 425), popcornmeter: sc(90, 25000), imdb: sc(8.7, 540000), metacritic: { value: 83, count: 48 }, tmdb: { value: 84, count: 3158 } },
    typicalRuntime: 52,
    rtPath: "/tv/severance",
    where: [
      { key: "apple-tv", name: "Apple TV", logoPath: "/v9SnyvYt0U3KGgBH3Sbh3z4yODe.png", url: "https://tv.apple.com/us/show/severance/umc.cmc.1srk2goyh2q2zdxcx605w8vtx", direct: true, type: "stream" },
      { key: "amazon-video", name: "Prime Video", logoPath: "/gMZdpavHmxFNnLpMHwVxfqeux2g.png", url: "https://www.themoviedb.org/tv/95396-severance/watch?locale=US", direct: false, type: "buy" },
    ],
  },
  95480: {
    scores: { tomatometer: sc(97, 210), popcornmeter: sc(91, 5000), imdb: sc(8.2, 98000), metacritic: { value: 79, count: 31 }, tmdb: { value: 81, count: 1157 } },
    typicalRuntime: 50,
    rtPath: "/tv/slow_horses",
    // Announced next season (mock: TMDB has no air date yet), to show the "Season 7 premieres Mar 4" line.
    next: { season: 7, episode: 1, airDate: "2027-03-04" },
    where: [
      { key: "apple-tv", name: "Apple TV", logoPath: "/v9SnyvYt0U3KGgBH3Sbh3z4yODe.png", url: "https://tv.apple.com/us/show/slow-horses/umc.cmc.2szz3fdt71tl1ulnbp8utgq5o", direct: true, type: "stream" },
      { key: "amazon-video", name: "Prime Video", logoPath: "/gMZdpavHmxFNnLpMHwVxfqeux2g.png", url: "https://www.themoviedb.org/tv/95480-slow-horses/watch?locale=US", direct: false, type: "buy" },
    ],
  },
};

export type BrowseShow = {
  id: number;
  name: string;
  posterPath: string;
  year: string;
  genre: string | null;
  tomatometer: Score;
  popcornmeter: Score;
  imdb: Score;
  /** Only the three fixture shows have a page. */
  hasPage: boolean;
  tmdbAverage: number;
};

const TV_GENRES: Record<number, string> = { 10759: "Action", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 10762: "Kids", 9648: "Mystery", 10763: "News", 10764: "Reality", 10765: "Sci-Fi", 10766: "Soap", 10767: "Talk", 10768: "War", 37: "Western" };

/** Plausible scores from TMDB's average: a small, deterministic spread so cards differ (mock only). */
function mockScores(avg: number, votes: number, seed: number) {
  const j = (n: number) => ((seed * 9301 + n * 49297) % 233280) / 233280; // 0..1
  const base = Math.min(98, Math.max(55, Math.round(avg * 10 + 8 * (j(1) - 0.3))));
  return {
    tomatometer: sc(Math.min(100, base + Math.round(j(2) * 6)), 40 + Math.round(j(3) * 400)),
    popcornmeter: sc(Math.max(50, base - 8 + Math.round(j(4) * 10)), Math.max(100, votes * 4)),
    imdb: sc(Math.round(Math.min(9.4, Math.max(5.5, avg + 0.2 * (j(5) - 0.4))) * 10) / 10, Math.max(500, votes * 40)),
  };
}

type Rec = Tmdb["recommendations"]["results"][number];
const toBrowse = (r: Rec): BrowseShow => ({
  id: r.id,
  name: r.name,
  posterPath: r.poster_path as string,
  year: r.first_air_date?.slice(0, 4) ?? "",
  genre: TV_GENRES[r.genre_ids?.[0] as number] ?? null,
  ...mockScores(r.vote_average, r.vote_count, r.id),
  hasPage: false,
  tmdbAverage: r.vote_average,
});

const ofShow = (id: number): BrowseShow => {
  const f = FIX[id].tmdb;
  const m = MOCK[id];
  return {
    id,
    name: f.name,
    posterPath: f.poster_path as string,
    year: f.first_air_date.slice(0, 4),
    genre: f.genres[0]?.name ?? null,
    tomatometer: m.scores.tomatometer,
    popcornmeter: m.scores.popcornmeter,
    imdb: m.scores.imdb,
    hasPage: true,
    tmdbAverage: f.vote_average,
  };
};

/** All shows we can draw a card for: the three fixture shows first, then TMDB's recommendations for them (deduped). */
export function browseShows(): BrowseShow[] {
  const seen = new Set<number>(SHOW_IDS);
  const out: BrowseShow[] = SHOW_IDS.map(ofShow);
  for (const id of SHOW_IDS)
    for (const r of FIX[id].tmdb.recommendations.results) {
      if (seen.has(r.id) || !r.poster_path) continue;
      seen.add(r.id);
      out.push(toBrowse(r));
    }
  return out;
}

export function getShow(id: number): Show | null {
  const f = FIX[id];
  const m = MOCK[id];
  if (!f || !m) return null;
  const t = f.tmdb;
  const status = t.status as Show["status"];
  const ended = status === "Ended" || status === "Canceled";
  const last = t.seasons.filter((s) => s.season_number > 0 && s.air_date).sort((a, b) => b.season_number - a.season_number)[0];
  const trailer = t.videos.results.find((v) => v.type === "Trailer") ?? t.videos.results.find((v) => v.type === "Teaser") ?? null;
  const mockNext = m.next ?? null;
  const tmdbNext = t.next_episode_to_air as { season_number: number; episode_number: number; air_date: string } | null;
  const next = mockNext ?? (tmdbNext ? { season: tmdbNext.season_number, episode: tmdbNext.episode_number, airDate: tmdbNext.air_date } : null);
  const undated = t.seasons.filter((s) => s.season_number > 0 && !s.air_date).sort((a, b) => a.season_number - b.season_number)[0];
  return {
    id,
    name: t.name,
    tagline: t.tagline || null,
    overview: t.overview,
    years: { start: t.first_air_date.slice(0, 4), end: ended ? t.last_air_date.slice(0, 4) : null },
    status,
    seasons: t.seasons.filter((s) => s.season_number > 0 && s.air_date).length,
    episodes: t.number_of_episodes,
    runtime: m.typicalRuntime,
    networks: t.networks.map((n) => n.name),
    creators: t.created_by.map((c) => ({ id: c.id, name: c.name })),
    contentRating: t.content_ratings.results[0]?.rating ?? null,
    genres: t.genres.map((g) => g.name),
    posterPath: t.poster_path,
    backdropPath: t.backdrop_path,
    palette: f.palette,
    trailerKey: trailer?.key ?? null,
    cast: t.aggregate_credits.cast.slice(0, 12).map((c) => ({ id: c.id, name: c.name, character: c.roles[0]?.character ?? "", profilePath: c.profile_path, episodes: c.total_episode_count })),
    firstAirDate: t.first_air_date,
    latestSeason: last ? { number: last.season_number, airDate: last.air_date as string } : null,
    next,
    nextSeasonNumber: !ended && !next && undated ? undated.season_number : null,
    scores: m.scores,
    where: m.where,
    similar: t.recommendations.results.filter((r) => r.poster_path).slice(0, 8).map(toBrowse),
    imdbId: t.external_ids.imdb_id ?? null,
    rtPath: m.rtPath,
    homepage: t.homepage || null,
    originalLanguage: t.original_language,
    originalName: t.original_name,
  };
}

export type BrowseMovie = { id: number; title: string; posterPath: string; year: string; tomatometer: Score; popcornmeter: Score; imdb: Score };
export function browseMovies(): BrowseMovie[] {
  return (movieFixture as { id: number; title: string; posterPath: string; releaseDate: string; voteAverage: number; voteCount: number }[])
    .filter((m) => m.voteCount >= 5)
    .slice(0, 12)
    .map((m) => ({ id: m.id, title: m.title, posterPath: m.posterPath, year: m.releaseDate.slice(0, 4), ...mockScores(m.voteAverage, m.voteCount, m.id) }));
}
