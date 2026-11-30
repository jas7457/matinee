/**
 * Search: query validation and result merging (pure, no I/O). TMDB gives movies, TV shows and people; we join the movies with
 * what we know (streaming services, US dates, scores) to say whether you can watch each one tonight. */
import { z } from "zod";
import type { MovieItem, WhereGroup } from "./movies-query";
import { releaseStatus, searchStatusFromTmdb, statusLabel, type ReleaseStatus } from "./movie-status";
import { cleanLine } from "./validation";

export const QUERY_MIN = 2;
export const QUERY_MAX = 80;
/** Rows in the type-ahead dropdown. */
export const DROPDOWN_MOVIES = 4;
export const DROPDOWN_PEOPLE = 3;
export const DROPDOWN_TV = 3;
/** TMDB serves at most this many pages for a query. */
export const MAX_PAGE = 10;

/** The search text as we use it: Unicode-normalized, control/bidi characters stripped, whitespace collapsed. null = not acceptable. */
export function normalizeQuery(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 400) return null;
  const q = cleanLine(raw);
  return q.length >= QUERY_MIN && q.length <= QUERY_MAX ? q : null;
}

export const searchParams = z.object({
  type: z.enum(["multi", "movie", "tv", "person"]).default("multi"),
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
});

/** `?q=&type=&page=` → validated values, or null when `q` is missing, too short or too long. */
export function parseSearchRequest(sp: URLSearchParams): { q: string; type: "multi" | "movie" | "tv" | "person"; page: number } | null {
  const q = normalizeQuery(sp.get("q"));
  if (q === null) return null;
  const rest = searchParams.safeParse({ type: sp.get("type") ?? undefined, page: sp.get("page") ?? undefined });
  if (!rest.success) return null;
  return { q, ...rest.data };
}

/** TMDB's results, trimmed to what we use. */
export type TmdbMovieHit = { id: number; title: string; releaseDate: string | null; posterPath: string | null };
export type TmdbTvHit = { id: number; name: string; firstAirDate: string | null; posterPath: string | null };
export type TmdbPersonHit = { id: number; name: string; profilePath: string | null; department: string | null; knownFor: string[] };

type RawMultiItem = {
  id?: number;
  media_type?: string;
  adult?: boolean;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  profile_path?: string | null;
  known_for_department?: string;
  known_for?: { title?: string; name?: string; media_type?: string }[];
};

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export function toMovieHit(r: RawMultiItem): TmdbMovieHit | null {
  if (!Number.isInteger(r.id) || !r.title || r.adult) return null;
  return { id: r.id!, title: r.title, releaseDate: isDate(r.release_date) ? r.release_date : null, posterPath: r.poster_path ?? null };
}

export function toTvHit(r: RawMultiItem): TmdbTvHit | null {
  if (!Number.isInteger(r.id) || !r.name || r.adult) return null;
  return { id: r.id!, name: r.name, firstAirDate: isDate(r.first_air_date) ? r.first_air_date : null, posterPath: r.poster_path ?? null };
}

export function toPersonHit(r: RawMultiItem): TmdbPersonHit | null {
  if (!Number.isInteger(r.id) || !r.name || r.adult) return null;
  const knownFor = (r.known_for ?? [])
    .map((k) => (k.media_type === "tv" ? k.name : k.title) ?? "")
    .filter(Boolean)
    .slice(0, 3);
  return { id: r.id!, name: r.name, profilePath: r.profile_path ?? null, department: r.known_for_department ?? null, knownFor };
}

/** A person whose name contains the query beats movies that merely mention it ("nolan": Christopher Nolan before "Facing Nolan"). */
export function peopleOutrank(q: string, movies: { title: string }[], people: { name: string }[]): boolean {
  const needle = q.trim().toLowerCase();
  return !!needle && !!people[0]?.name.toLowerCase().includes(needle) && !movies.some((m) => m.title.toLowerCase().startsWith(needle));
}

/** The same idea for TV: a show whose name starts with the query ("severance") is listed before movies that merely contain it. */
export function tvOutranks(q: string, movies: { title: string }[], tv: { name: string }[]): boolean {
  const needle = q.trim().toLowerCase();
  return !!needle && tv.some((t) => t.name.toLowerCase().startsWith(needle)) && !movies.some((m) => m.title.toLowerCase().startsWith(needle));
}

export type MultiHits = { movies: TmdbMovieHit[]; tv: TmdbTvHit[]; people: TmdbPersonHit[]; peopleFirst: boolean; tvFirst: boolean };

/**
 * `/search/multi`: keep movies, TV shows and people, each in TMDB's order. `q` only decides which group is listed first.
 */
export function splitMulti(results: RawMultiItem[] | undefined, q = ""): MultiHits {
  const movies: TmdbMovieHit[] = [];
  const shows: TmdbTvHit[] = [];
  const people: TmdbPersonHit[] = [];
  // Which kind TMDB ranks first decides which group the dropdown lists first ("nolan" → the person; "odyssey" → movies).
  let peopleFirst = false;
  let tvFirst = false;
  for (const r of results ?? []) {
    const first = movies.length + shows.length + people.length === 0;
    if (r.media_type === "movie") {
      const m = toMovieHit(r);
      if (m) movies.push(m);
    } else if (r.media_type === "tv") {
      const t = toTvHit(r);
      if (t) {
        shows.push(t);
        if (first) tvFirst = true;
      }
    } else if (r.media_type === "person") {
      const p = toPersonHit(r);
      if (p) {
        people.push(p);
        if (first) peopleFirst = true;
      }
    }
  }
  return { movies, tv: shows, people, peopleFirst: peopleFirst || peopleOutrank(q, [...movies, ...shows.map((t) => ({ title: t.name }))], people), tvFirst: tvFirst || tvOutranks(q, movies, shows) };
}

/** What we know of a movie from our own database. */
export type KnownMovie = {
  item: MovieItem;
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
  mdblistDigitalDate: string | null;
  /** The announced home date the Coming soon sync stored (also for a movie out today that isn't on a service yet). */
  upcomingHomeDate?: string | null;
  /** That announced home date is the reference country's. */
  upcomingHomeFallback?: boolean;
  inTheaters: boolean;
  isListed: boolean;
};

const OFFER_TYPE = { stream: "flatrate", free: "free", rent: "rent", buy: "buy" } as const satisfies Record<WhereGroup["type"], string>;

export type SearchMovie = {
  id: number;
  title: string;
  year: string | null;
  posterPath: string | null;
  status: ReleaseStatus;
  /** "In theaters" / "Coming Mar 6" / "" (services are shown as logos instead). */
  label: string;
  /** The date in `label` is the reference country's (shown as "(US date)"). */
  labelFallback: boolean;
  services: { key: string; name: string; logoPath: string | null }[];
};
/** A TV show in the results: poster, name, first-air year; links to `/tv/<id>`. */
export type SearchTv = { id: number; name: string; year: string | null; posterPath: string | null };
/** A Matinee user in the results (never an email or internal id): links to `/u/<handle>`. */
export type SearchUser = { handle: string; name: string; image: string | null };
export type SearchPerson = { id: number; name: string; profilePath: string | null; department: string | null; knownFor: string[] };

function statusOf(hit: TmdbMovieHit, known: KnownMovie | undefined, today: string): ReleaseStatus {
  if (!known) return searchStatusFromTmdb(hit.releaseDate, today);
  return releaseStatus({
    offerTypes: known.item.where.map((g) => OFFER_TYPE[g.type]),
    usTheatricalDate: known.item.usTheatricalDate,
    usDigitalDate: known.usDigitalDate,
    usPhysicalDate: known.usPhysicalDate,
    mdblistDigitalDate: known.mdblistDigitalDate,
    inTheaters: known.inTheaters,
    upcomingHome: known.upcomingHomeDate ? { date: known.upcomingHomeDate, serviceName: null, fallback: !!known.upcomingHomeFallback } : null,
    homeFallback: known.item.homeFallback,
    tmdbReleaseDate: hit.releaseDate,
    today,
  });
}

/** Year shown for a result: our US date when we have one, else TMDB's. */
const yearOf = (hit: TmdbMovieHit, known: KnownMovie | undefined) => (known?.item.usTheatricalDate ?? hit.releaseDate ?? known?.item.homeReleaseDate)?.slice(0, 4) || null;

/** Join TMDB's movie hits with our database (by id): status, services and poster. Keeps TMDB's order, drops duplicates. */
export function mergeMovies(hits: TmdbMovieHit[], known: Map<number, KnownMovie>, today: string): SearchMovie[] {
  const seen = new Set<number>();
  const out: SearchMovie[] = [];
  for (const hit of hits) {
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    const k = known.get(hit.id);
    const status = statusOf(hit, k, today);
    const services = k ? [...new Map(k.item.where.flatMap((g) => g.services).map((s) => [s.key, { key: s.key, name: s.name, logoPath: s.logoPath }])).values()].slice(0, 4) : [];
    out.push({
      id: hit.id,
      title: hit.title,
      year: yearOf(hit, k),
      posterPath: hit.posterPath ?? k?.item.posterPath ?? null,
      status,
      label: statusLabel(status, today),
      labelFallback: status.kind === "coming" && !!status.fallback,
      services,
    });
  }
  return out;
}

/** TMDB's TV hits as result rows (TMDB's order, duplicates dropped). */
export function mergeTv(hits: TmdbTvHit[]): SearchTv[] {
  const seen = new Set<number>();
  return hits.filter((h) => !seen.has(h.id) && seen.add(h.id)).map((h) => ({ id: h.id, name: h.name, year: h.firstAirDate?.slice(0, 4) ?? null, posterPath: h.posterPath }));
}

/**
 * The dropdown's answer from `/search/multi` hits: movies (joined with what we know), TV shows and people.
 */
export function dropdownGroups(hits: MultiHits) {
  return { movies: hits.movies.slice(0, DROPDOWN_MOVIES), tv: hits.tv.slice(0, DROPDOWN_TV), people: hits.people.slice(0, DROPDOWN_PEOPLE), peopleFirst: hits.peopleFirst, tvFirst: hits.tvFirst };
}

/** A poster card for a result: our full data when we know the movie, a TMDB-only card otherwise. */
export function toCardItem(hit: TmdbMovieHit, known: KnownMovie | undefined, today: string): { item: MovieItem; note: string } {
  const m = mergeMovies([hit], known ? new Map([[hit.id, known]]) : new Map(), today)[0];
  const none = { value: null, count: null, faded: false };
  const base: MovieItem = known?.item ?? {
    tmdbId: hit.id, title: hit.title, posterPath: hit.posterPath, backdropPath: null, posterColor: null, trailerKey: null, overview: null, runtime: null,
    usTheatricalDate: null, homeReleaseDate: null, homeFallback: false, homeLabel: "", theatersLabel: "", atHome: false, genres: [], tomatometer: none, popcornmeter: none, imdb: none, where: [],
  };
  // The poster chip says where you stand: our home-release chip when it's streaming, else "In theaters" / "Coming …" / the year.
  const chip = m.status.kind === "streaming" ? base.homeLabel : m.label || m.year || "Not streaming";
  // The chip is our home chip when it is streaming (its date may be borrowed), else the status text (whose date may be).
  const homeFallback = m.status.kind === "streaming" ? base.homeFallback : m.labelFallback;
  return { item: { ...base, title: hit.title, posterPath: hit.posterPath ?? base.posterPath, homeLabel: chip, homeFallback }, note: chip === m.year ? "" : (m.year ?? "") };
}

export type SearchResponse = {
  q: string;
  movies: SearchMovie[];
  /** TV shows. */
  tv?: SearchTv[];
  people: SearchPerson[];
  /** Matinee users (filled by `/api/search/users`, signed-in viewers only; kept apart from TMDB people). */
  users?: SearchUser[];
  /** List the people before the movies. */
  peopleFirst?: boolean;
  /** List TV shows before the movies. */
  tvFirst?: boolean;
};

/** A search hit the list's "Add titles" panel can add: a movie or a TV show. `key` is the browser's title key (minus the id for a show). */
export type AddHit = { key: number; id: number; media: "movie" | "tv"; title: string; year: string | null; posterPath: string | null; label: string };

/** The dropdown answer as one list of addable titles; the group TMDB ranks first leads. */
export function addTitleHits(data: { movies?: SearchMovie[]; tv?: SearchTv[]; tvFirst?: boolean } | null | undefined): AddHit[] {
  const movies: AddHit[] = (data?.movies ?? []).map((m) => ({ key: m.id, id: m.id, media: "movie", title: m.title, year: m.year, posterPath: m.posterPath, label: m.label }));
  const shows: AddHit[] = (data?.tv ?? []).map((s) => ({ key: -s.id, id: s.id, media: "tv", title: s.name, year: s.year, posterPath: s.posterPath, label: "TV show" }));
  return data?.tvFirst ? [...shows, ...movies] : [...movies, ...shows];
}

/** The user search treats a leading "@" as "looking for a username": that section leads. */
export const usersFirst = (q: string): boolean => q.startsWith("@");

/** Rows of Matinee users in the type-ahead dropdown. */
export const DROPDOWN_USERS = 3;
