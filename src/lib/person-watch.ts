/** "Watch tonight" on the person page (pure): which services to filter by, TMDB offers → the card's where-to-watch. */
import { REFERENCE_COUNTRY, type CountryCode } from "./countries";
import type { WhereGroup, MovieItem } from "./movies-query";
import { isMeaningfulTv, rankWeight, type FilmographyEntry } from "./person";
import { mapProvider, SERVICES } from "./services";
import { tmdbWatchUrl } from "./watch-links";

export type StreamType = "flatrate" | "free" | "ads";
export const STREAM_TYPES: readonly StreamType[] = ["flatrate", "free", "ads"];
/** Most movies we look up where-to-watch for (and so the most we ever show). */
export const TONIGHT_MAX = 24;
/** Cards shown before "Show all N". */
export const TONIGHT_FIRST = 12;
/** Parallel TMDB requests for per-movie providers. */
export const PROVIDER_CONCURRENCY = 6;

export type StreamOffer = { type: StreamType; providerId: number; name: string; logoPath: string | null };

/** One streaming movie: TMDB discover fields plus its US offers (flatrate / free / ads only). */
export type StreamingMovie = {
  id: number;
  title: string;
  releaseDate: string | null;
  posterPath: string | null;
  popularity: number;
  offers: StreamOffer[];
};

export type DiscoverHit = { id: number; title: string; release_date?: string; poster_path?: string | null; popularity?: number };

/**
 * TMDB provider ids behind some of OUR service keys. A key can map to several providers (Netflix: 8 + the ads tier 1796).
 * SERVICES lists the ids it knows; `known` adds whatever the daily sync stored (`providers.service_key`), which also covers
 * the services SERVICES only matches by name (AMC+, Starz…). Unknown keys map to nothing. Sorted, deduped.
 */
export function providerIdsForServices(keys: string[], known: { id: number; serviceKey: string | null }[] = []): number[] {
  const want = new Set(keys);
  const ids = new Set<number>();
  for (const s of SERVICES) if (want.has(s.key)) for (const id of s.providerIds ?? []) ids.add(id);
  for (const p of known) if (p.serviceKey && want.has(p.serviceKey)) ids.add(p.id);
  return [...ids].sort((a, b) => a - b);
}

export type WatchScope = {
  /** The services filter in effect: [] = every subscription / free / ad-supported service. */
  keys: string[];
  /** TMDB provider ids for `keys` (empty when not filtering). */
  providerIds: number[];
  /** The person has services (saved, or the cookie's) and the page can widen to all. */
  canWiden: boolean;
};

/**
 * The services rule: if the viewer has services (saved on their profile, else the cookie), Watch tonight filters to them and
 * `?all=1` widens it; with none (or none we can map to TMDB providers) it shows everything that streams.
 */
export function resolveWatchScope(resolvedServices: string[], known: { id: number; serviceKey: string | null }[], all: boolean): WatchScope {
  const keys = [...new Set(resolvedServices)];
  const providerIds = providerIdsForServices(keys, known);
  if (!keys.length || !providerIds.length) return { keys: [], providerIds: [], canWiden: false };
  return all ? { keys: [], providerIds: [], canWiden: true } : { keys, providerIds, canWiden: true };
}

/** Run `fn` over `items` with at most `limit` in flight; results in input order. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Discover results → the movies to look up. TMDB's `with_people` matches ANY credit (cast, directing, writing, producing, but also
 * "thanks" and other crew), so with `strict` only movies the person is credited on in the filmography stay (Nolan: no Sinners).
 * Appearances (a documentary or making-of where they play themselves) and duplicates go; popularity order is kept; at most `max`.
 */
export function pickTonight(hits: DiscoverHit[], filmography: Pick<FilmographyEntry, "id" | "appearance">[], o: { strict?: boolean; max?: number } = {}): DiscoverHit[] {
  const skip = new Set(filmography.filter((e) => e.appearance).map((e) => e.id));
  const credited = new Set(filmography.map((e) => e.id));
  const seen = new Set<number>();
  return hits.filter((h) => Number.isInteger(h.id) && h.title && !skip.has(h.id) && (!o.strict || credited.has(h.id)) && !seen.has(h.id) && seen.add(h.id)).slice(0, o.max ?? TONIGHT_MAX);
}

/** Most shows Watch tonight adds (they come from our own database: no TMDB request per show). */
export const TONIGHT_SHOWS_MAX = 12;

/** Watch tonight, signed in: leave out the titles the viewer marked Not interested (before the picks, so the list is still full). */
export const dropHidden = <T extends { id: number }>(items: T[], hidden: ReadonlySet<number>): T[] => (hidden.size ? items.filter((i) => !hidden.has(i.id)) : items);

/** The shows in a filmography worth looking up in our database for Watch tonight: real credits (not appearances, not guest spots). */
export const tonightShowIds = (filmography: FilmographyEntry[], hidden: ReadonlySet<number> = new Set()): number[] => dropHidden(filmography.filter(isMeaningfulTv), hidden).map((e) => e.id);

/** The meaningful TV credits that stream (`streaming`: ids our database says are on a service), most notable first. */
export function pickTonightShows(filmography: FilmographyEntry[], streaming: Set<number>, max = TONIGHT_SHOWS_MAX): FilmographyEntry[] {
  return filmography
    .filter((e) => isMeaningfulTv(e) && streaming.has(e.id))
    .sort((a, b) => rankWeight(b) - rankWeight(a) || b.popularity - a.popularity || a.id - b.id)
    .slice(0, max);
}

/**
 * Movies and shows as one Watch tonight list. Without shows the movies keep TMDB's popularity order; with shows everything is ordered
 * by `weight` (`rankWeight` of its credit: a movie's votes, a show's scaled votes), movies first on ties. At most `max`.
 */
export function mergeTonight<T extends { weight: number; kind: "movie" | "show" }>(movies: T[], shows: T[], max = TONIGHT_MAX): T[] {
  if (!shows.length) return movies.slice(0, max);
  return [...movies, ...shows].sort((a, b) => b.weight - a.weight || (a.kind === b.kind ? 0 : a.kind === "movie" ? -1 : 1)).slice(0, max);
}

/** TMDB's US `flatrate` / `free` / `ads` lists → offers (rent and buy are ignored). */
export function usStreamOffers(region: { flatrate?: Provider[]; free?: Provider[]; ads?: Provider[] } | undefined): StreamOffer[] {
  if (!region) return [];
  return STREAM_TYPES.flatMap((type) =>
    (region[type] ?? [])
      .filter((p) => Number.isInteger(p.provider_id) && typeof p.provider_name === "string")
      .map((p) => ({ type, providerId: p.provider_id, name: p.provider_name, logoPath: p.logo_path ?? null })),
  );
}
type Provider = { provider_id: number; provider_name: string; logo_path?: string | null };

/** Offers → where-to-watch groups on OUR service keys and logos (`logos` from the services table; the TMDB logo otherwise). */
export function offersToWhere(offers: StreamOffer[], movieId: number, logos: Map<string, { name: string; logoPath: string | null }> = new Map(), country: CountryCode = REFERENCE_COUNTRY): WhereGroup[] {
  const url = tmdbWatchUrl(movieId, country);
  const groups: { type: WhereGroup["type"]; list: Map<string, WhereGroup["services"][number] & { o: number }> }[] = [
    { type: "stream", list: new Map() },
    { type: "free", list: new Map() },
  ];
  for (const o of offers) {
    const g = groups[o.type === "flatrate" ? 0 : 1];
    const m = mapProvider({ provider_id: o.providerId, provider_name: o.name });
    if (g.list.has(m.key)) continue;
    const ours = logos.get(m.key);
    g.list.set(m.key, { key: m.key, name: ours?.name ?? m.name, logoPath: ours?.logoPath ?? o.logoPath, url, direct: false, o: m.sortOrder });
  }
  return groups
    .filter((g) => g.list.size)
    .map((g) => ({
      type: g.type,
      services: [...g.list.values()]
        .sort((a, b) => a.o - b.o || a.name.localeCompare(b.name))
        .map((s) => ({ key: s.key, name: s.name, logoPath: s.logoPath, url: s.url, direct: s.direct })),
    }));
}

const hasStreaming = (item: Pick<MovieItem, "where">) => item.where.some((g) => g.type === "stream" || g.type === "free");

const NO_SCORE = { value: null, count: null, faded: false };

/**
 * The card for one streaming movie. In our database: our data (scores, direct links), with TMDB's live offers filling in when
 * we don't list it on a streaming service (rent/buy logos are left out: this list is what you can stream). Not in our database: a plain TMDB card. The poster chip is the release year.
 */
export function streamingItem(m: StreamingMovie, known: MovieItem | undefined, logos: Map<string, { name: string; logoPath: string | null }>, country: CountryCode = REFERENCE_COUNTRY): MovieItem {
  const year = m.releaseDate?.slice(0, 4) ?? "TBA";
  const live = offersToWhere(m.offers, m.id, logos, country);
  if (known) return { ...known, homeLabel: year, homeFallback: false, where: hasStreaming(known) ? known.where.filter((g) => g.type === "stream" || g.type === "free") : live };
  return {
    tmdbId: m.id,
    title: m.title,
    posterPath: m.posterPath,
    backdropPath: null,
    posterColor: null,
    trailerKey: null,
    overview: null,
    runtime: null,
    usTheatricalDate: null,
    homeReleaseDate: null,
    homeFallback: false,
    homeLabel: year,
    theatersLabel: year,
    atHome: true,
    genres: [],
    tomatometer: NO_SCORE,
    popcornmeter: NO_SCORE,
    imdb: NO_SCORE,
    where: live,
  };
}
