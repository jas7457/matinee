/** Minimal typed TMDB v3 client (Bearer auth), with throttling and retries. Server-side only. */

const BASE = "https://api.themoviedb.org/3";
/** Gentle: TMDB allows ~50 req/s; we stay at ~20 req/s. */
const MIN_INTERVAL_MS = 50;
const MAX_RETRIES = 5;

export interface TmdbDiscoverItem {
  id: number;
  title: string;
  release_date?: string;
  poster_path?: string | null;
  popularity?: number;
  vote_count?: number;
}
export interface TmdbDiscoverPage {
  page: number;
  total_pages: number;
  total_results: number;
  results: TmdbDiscoverItem[];
}
export interface TmdbGenre {
  id: number;
  name: string;
}
export interface TmdbProvider {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
  display_priority?: number;
}
export interface TmdbReleaseDate {
  type: number; // 1 premiere, 2 limited, 3 theatrical, 4 digital, 5 physical, 6 TV
  release_date: string; // ISO datetime
  certification?: string;
  /** Free text (TMDB's "note"): the service for streaming premieres ("Netflix"), the festival for premieres, … */
  note?: string;
}
export interface TmdbReleaseDatesCountry {
  iso_3166_1: string;
  release_dates: TmdbReleaseDate[];
}
export interface TmdbWatchRegion {
  link?: string;
  flatrate?: TmdbProvider[];
  free?: TmdbProvider[];
  ads?: TmdbProvider[];
  rent?: TmdbProvider[];
  buy?: TmdbProvider[];
}
import { REFERENCE_COUNTRY, tmdbRegion, type CountryCode } from "./countries";
import type { TmdbVideo } from "./trailer";

export interface TmdbMovieDetails {
  id: number;
  imdb_id?: string | null;
  title: string;
  overview?: string | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  runtime?: number | null;
  adult?: boolean;
  original_language?: string;
  popularity?: number;
  vote_average?: number;
  vote_count?: number;
  genres?: TmdbGenre[];
  release_date?: string;
  release_dates?: { results: TmdbReleaseDatesCountry[] };
  "watch/providers"?: { results: Record<string, TmdbWatchRegion> };
  external_ids?: { imdb_id?: string | null };
  videos?: { results: TmdbVideo[] };
  /** The series it belongs to (null / absent: none). */
  belongs_to_collection?: { id: number; name?: string; poster_path?: string | null; backdrop_path?: string | null } | null;
}

export class TmdbError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let nextSlot = 0;
/** Space request starts at least MIN_INTERVAL_MS apart (shared across concurrent callers). */
async function throttle() {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + MIN_INTERVAL_MS;
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}

async function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const token = process.env.TMDB_READ_TOKEN;
  if (!token) throw new Error("TMDB_READ_TOKEN is not set");
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));

  for (let attempt = 0; ; attempt++) {
    await throttle();
    let res: Response | undefined;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, accept: "application/json" } });
    } catch (err) {
      if (attempt >= MAX_RETRIES) throw err;
    }
    if (res?.ok) return (await res.json()) as T;
    if (res && res.status !== 429 && res.status < 500) {
      throw new TmdbError(`TMDB ${res.status} for ${path}`, res.status);
    }
    if (attempt >= MAX_RETRIES) throw new TmdbError(`TMDB ${res?.status ?? "network error"} for ${path}`, res?.status ?? 0);
    const retryAfter = Number(res?.headers.get("retry-after"));
    const wait = retryAfter > 0 ? retryAfter * 1000 : Math.min(500 * 2 ** attempt, 15000);
    await new Promise((r) => setTimeout(r, wait));
  }
}

export interface DiscoverParams {
  page: number;
  /** e.g. "4" or "2|3". Applies to the US release dates. */
  releaseTypes: string;
  /** e.g. "flatrate|free|ads" */
  monetization: string;
  releaseDateGte: string;
  sortBy?: string;
}

export function discoverMovies(p: DiscoverParams) {
  return get<TmdbDiscoverPage>("/discover/movie", {
    region: "US",
    watch_region: "US",
    with_watch_monetization_types: p.monetization,
    with_release_type: p.releaseTypes,
    "release_date.gte": p.releaseDateGte,
    sort_by: p.sortBy ?? "primary_release_date.asc",
    include_adult: "false",
    page: Math.min(p.page, 500),
  });
}

/**
 * Movies a person worked on (cast OR crew: TMDB's `with_people` covers acting, directing, writing, producing…) that stream in the US
 * (subscription, free or ad-supported), most popular first. `providerIds`: only movies on one of these TMDB providers (OR).
 */
export function discoverStreamingByPerson(p: { personId: number; providerIds?: number[]; page?: number; /** TMDB region code (default US). */ region?: string }) {
  return get<TmdbDiscoverPage>("/discover/movie", {
    with_people: p.personId,
    watch_region: p.region ?? "US",
    with_watch_monetization_types: "flatrate|free|ads",
    with_watch_providers: p.providerIds?.length ? p.providerIds.join("|") : undefined,
    sort_by: "popularity.desc",
    include_adult: "false",
    language: "en-US",
    page: Math.min(p.page ?? 1, 500),
  });
}

/** A movie's watch providers by country (`/movie/{id}/watch/providers`). */
export function getMovieWatchProviders(id: number) {
  return get<{ id: number; results: Record<string, TmdbWatchRegion> }>(`/movie/${id}/watch/providers`);
}

/** TMDB's US "now playing" list (one page; ~20 movies). */
export function nowPlayingMovies(page: number, country: CountryCode = REFERENCE_COUNTRY) {
  return get<TmdbDiscoverPage>("/movie/now_playing", { region: tmdbRegion(country), language: "en-US", page: Math.min(page, 500) });
}

/** US movies with a theatrical or limited release between two dates (catches wide and limited releases now_playing misses). */
export function discoverTheatrical(p: { page: number; from: string; to: string; country?: CountryCode }) {
  return get<TmdbDiscoverPage>("/discover/movie", {
    region: tmdbRegion(p.country ?? REFERENCE_COUNTRY),
    with_release_type: "2|3",
    "release_date.gte": p.from,
    "release_date.lte": p.to,
    sort_by: "popularity.desc",
    include_adult: "false",
    page: Math.min(p.page, 500),
  });
}

/**
 * US movies with a release of these types ("2|3" theatrical / limited, "4" digital) between two dates, most popular first.
 * (TMDB matches ANY of the movie's US dates in the range, so callers still check the movie's own dates.)
 */
export function discoverUpcoming(p: { page: number; releaseTypes: string; from: string; to: string; country?: CountryCode }) {
  return get<TmdbDiscoverPage>("/discover/movie", {
    region: tmdbRegion(p.country ?? REFERENCE_COUNTRY),
    with_release_type: p.releaseTypes,
    "release_date.gte": p.from,
    "release_date.lte": p.to,
    sort_by: "popularity.desc",
    include_adult: "false",
    page: Math.min(p.page, 500),
  });
}

/**
 * Back catalog: US movies with ANY US release (theatrical, limited, digital, physical) in one calendar year that are available
 * on a US service now (subscription, free, rent or buy) and have at least `minVotes` TMDB votes, most voted first (so a page cap
 * cuts the least notable tail). TMDB matches ANY of a movie's US dates in the year, so callers still check the movie's own dates.
 */
export function discoverYear(p: { page: number; year: number; minVotes: number; country?: CountryCode }) {
  const country = p.country ?? REFERENCE_COUNTRY;
  // Another country: TMDB's release dates there are sparse (most titles have none), so the year is the title's primary release date
  // and the only country condition is where it can be watched. The reference country keeps its release-type rule.
  const byCountry =
    country === REFERENCE_COUNTRY
      ? { region: tmdbRegion(country), with_release_type: "2|3|4|5", "release_date.gte": `${p.year}-01-01`, "release_date.lte": `${p.year}-12-31` }
      : { "primary_release_date.gte": `${p.year}-01-01`, "primary_release_date.lte": `${p.year}-12-31` };
  return get<TmdbDiscoverPage>("/discover/movie", {
    watch_region: tmdbRegion(country),
    with_watch_monetization_types: "flatrate|free|ads|rent|buy",
    ...byCountry,
    "vote_count.gte": p.minVotes,
    sort_by: "vote_count.desc",
    include_adult: "false",
    page: Math.min(p.page, 500),
  });
}

/**
 * New releases that can be watched in another country (its watch providers, any monetization): primary release date from `releaseDateGte`
 * and at least `minVotes` TMDB votes (brand-new titles have few; the reference country's own passes catch the rest). The reference
 * country uses `discoverMovies` (release types), which relies on dates TMDB does not have for most other countries.
 */
export function discoverWatchable(p: { page: number; country: CountryCode; monetization: string; releaseDateGte: string; minVotes?: number }) {
  return get<TmdbDiscoverPage>("/discover/movie", {
    watch_region: tmdbRegion(p.country),
    with_watch_monetization_types: p.monetization,
    "primary_release_date.gte": p.releaseDateGte,
    "vote_count.gte": p.minVotes,
    sort_by: "primary_release_date.asc",
    include_adult: "false",
    page: Math.min(p.page, 500),
  });
}

export function getMovie(id: number) {
  return get<TmdbMovieDetails>(`/movie/${id}`, {
    append_to_response: "release_dates,watch/providers,external_ids,videos",
  });
}

/** A collection ("series") and all its parts (`/collection/{id}`). */
export function getCollection(id: number) {
  return get<{ id: number; name: string; poster_path?: string | null; backdrop_path?: string | null; parts?: unknown[] }>(`/collection/${id}`, { language: "en-US" });
}

/** Just the series a movie belongs to (a plain `/movie/{id}`: small, no appended data), for the targeted backfill. */
export async function getMovieCollectionId(id: number): Promise<number | null> {
  const m = await get<{ belongs_to_collection?: { id?: number } | null }>(`/movie/${id}`, { language: "en-US" });
  return typeof m.belongs_to_collection?.id === "number" ? m.belongs_to_collection.id : null;
}

/** A movie's videos (English), for the trailer backfill. */
export function getMovieVideos(id: number) {
  return get<{ results: TmdbVideo[] }>(`/movie/${id}/videos`, { language: "en-US" });
}

export async function getGenres() {
  return (await get<{ genres: TmdbGenre[] }>("/genre/movie/list", { language: "en-US" })).genres;
}

export async function getProviders(country: CountryCode = REFERENCE_COUNTRY) {
  return (await get<{ results: TmdbProvider[] }>("/watch/providers/movie", { watch_region: tmdbRegion(country) })).results;
}
export const getUsProviders = () => getProviders(REFERENCE_COUNTRY);

/* ───────────────────────── TV ───────────────────────── */

export interface TmdbTvDiscoverItem {
  id: number;
  name: string;
  first_air_date?: string;
  poster_path?: string | null;
  popularity?: number;
  vote_count?: number;
  original_language?: string;
  genre_ids?: number[];
}
export interface TmdbTvDiscoverPage {
  page: number;
  total_pages: number;
  total_results: number;
  results: TmdbTvDiscoverItem[];
}
export interface TmdbTvSeason {
  season_number: number;
  air_date?: string | null;
  episode_count?: number;
  name?: string | null;
  poster_path?: string | null;
}
export interface TmdbTvEpisode {
  air_date?: string | null;
  season_number?: number;
  episode_number?: number;
  runtime?: number | null;
  name?: string | null;
  still_path?: string | null;
  overview?: string | null;
}
export interface TmdbTvDetails {
  id: number;
  name: string;
  original_name?: string;
  original_language?: string;
  overview?: string | null;
  tagline?: string | null;
  first_air_date?: string | null;
  last_air_date?: string | null;
  status?: string;
  type?: string;
  in_production?: boolean;
  number_of_seasons?: number;
  number_of_episodes?: number;
  episode_run_time?: number[];
  networks?: { id: number; name: string; logo_path?: string | null }[];
  created_by?: { id: number; name: string }[];
  origin_country?: string[];
  genres?: TmdbGenre[];
  seasons?: TmdbTvSeason[];
  last_episode_to_air?: TmdbTvEpisode | null;
  next_episode_to_air?: TmdbTvEpisode | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  popularity?: number;
  vote_average?: number;
  vote_count?: number;
  adult?: boolean;
  "watch/providers"?: { results: Record<string, TmdbWatchRegion> };
  content_ratings?: { results: { iso_3166_1: string; rating?: string }[] };
  external_ids?: { imdb_id?: string | null };
  videos?: { results: TmdbVideo[] };
  recommendations?: { results: { id: number }[] };
}

/**
 * Shows that stream in the US (any monetization) between two first-air dates (or aired since `airDateGte`), with at least `minVotes`
 * TMDB votes (sorted by votes) or by popularity. Genres in `withoutGenres` are skipped (pipe = any of them).
 */
export function discoverTv(p: {
  page: number;
  /** Only shows available on a US service (the catalog passes); false for announced premieres, which have no providers yet. */
  watchable?: boolean;
  monetization?: string;
  firstAirFrom?: string;
  firstAirTo?: string;
  /** Any episode aired on or after this date (shows that began before the window but kept airing). */
  airDateGte?: string;
  minVotes?: number;
  sortBy?: string;
  withoutGenres?: readonly number[];
  /** Whose watch providers (default: the reference country). */
  country?: CountryCode;
}) {
  return get<TmdbTvDiscoverPage>("/discover/tv", {
    watch_region: p.watchable === false ? undefined : tmdbRegion(p.country ?? REFERENCE_COUNTRY),
    with_watch_monetization_types: p.watchable === false ? undefined : p.monetization,
    "first_air_date.gte": p.firstAirFrom,
    "first_air_date.lte": p.firstAirTo,
    "air_date.gte": p.airDateGte,
    "vote_count.gte": p.minVotes,
    without_genres: p.withoutGenres?.length ? p.withoutGenres.join("|") : undefined,
    sort_by: p.sortBy ?? "vote_count.desc",
    include_adult: "false",
    language: "en-US",
    page: Math.min(p.page, 500),
  });
}

export function getTv(id: number) {
  return get<TmdbTvDetails>(`/tv/${id}`, {
    language: "en-US",
    append_to_response: "watch/providers,content_ratings,videos,recommendations,external_ids",
  });
}

/** `/tv/{id}/season/{n}`: one season with all its episodes (`air_date` per episode). */
export interface TmdbTvSeasonDetails extends TmdbTvSeason {
  episodes?: TmdbTvEpisode[];
}

/** TMDB allows at most 20 `append_to_response` values per request. */
export const TV_SEASON_APPENDS_MAX = 20;

/**
 * The show's season list plus the full detail (episodes) of the requested seasons, in ONE request (`append_to_response=season/1,season/2,…`,
 * ≤ 20 seasons; season 0 = specials). A season TMDB doesn't have is simply absent from `details`. Throws TmdbError(404) for an unknown show.
 */
export async function getTvSeasons(id: number, seasonNumbers: number[]): Promise<{ seasons: TmdbTvSeason[]; details: Map<number, TmdbTvSeasonDetails> }> {
  const nums = [...new Set(seasonNumbers)].slice(0, TV_SEASON_APPENDS_MAX);
  const res = await get<{ seasons?: TmdbTvSeason[] } & Record<string, unknown>>(`/tv/${id}`, {
    language: "en-US",
    append_to_response: nums.length ? nums.map((n) => `season/${n}`).join(",") : undefined,
  });
  const details = new Map<number, TmdbTvSeasonDetails>();
  for (const n of nums) {
    const d = res[`season/${n}`] as TmdbTvSeasonDetails | undefined;
    if (d && typeof d === "object") details.set(n, d);
  }
  return { seasons: res.seasons ?? [], details };
}

export async function getTvGenres() {
  return (await get<{ genres: TmdbGenre[] }>("/genre/tv/list", { language: "en-US" })).genres;
}

export async function getTvProviders(country: CountryCode = REFERENCE_COUNTRY) {
  return (await get<{ results: TmdbProvider[] }>("/watch/providers/tv", { watch_region: tmdbRegion(country) })).results;
}
export const getUsTvProviders = () => getTvProviders(REFERENCE_COUNTRY);
