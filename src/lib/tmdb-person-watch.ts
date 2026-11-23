import "server-only";
import { cacheLife } from "next/cache";
import { discoverStreamingByPerson, getMovieWatchProviders } from "./tmdb";
import { PROVIDER_CONCURRENCY, mapPool, usStreamOffers, type DiscoverHit, type StreamOffer, type StreamingMovie } from "./person-watch";

/**
 * Movies a person worked on (any year, cast or crew) that stream in the US now, most popular first: TMDB discover, up to two
 * pages (40). `providerKey`: TMDB provider ids joined with "|" (only movies on one of them), "" = any service.
 * Cached a few hours per person + provider set.
 */
export async function getStreamingDiscover(personId: number, providerKey: string): Promise<DiscoverHit[]> {
  "use cache";
  cacheLife("hours");
  const providerIds = providerKey ? providerKey.split("|").map(Number).filter(Number.isInteger) : [];
  const first = await discoverStreamingByPerson({ personId, providerIds });
  const hits = [...first.results];
  if (first.total_pages > 1) hits.push(...(await discoverStreamingByPerson({ personId, providerIds, page: 2 })).results);
  return hits.map((h) => ({ id: h.id, title: h.title, release_date: h.release_date, poster_path: h.poster_path ?? null, popularity: h.popularity ?? 0 }));
}

/** A movie's US streaming offers (flatrate / free / ads) from TMDB (JustWatch), cached a day. */
export async function getStreamOffers(movieId: number): Promise<StreamOffer[]> {
  "use cache";
  cacheLife("days");
  const r = await getMovieWatchProviders(movieId);
  return usStreamOffers(r.results?.US);
}

/**
 * Discover hits with their offers; modest concurrency. A movie whose lookup fails is left out (a card without logos would say
 * nothing); lookups are only cached when they succeed, so it comes back next time.
 */
export async function withOffers(hits: DiscoverHit[]): Promise<StreamingMovie[]> {
  const found = await mapPool(hits, PROVIDER_CONCURRENCY, async (h): Promise<StreamingMovie | null> => {
    try {
      return {
        id: h.id,
        title: h.title,
        releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(h.release_date ?? "") ? h.release_date! : null,
        posterPath: h.poster_path ?? null,
        popularity: h.popularity ?? 0,
        offers: await getStreamOffers(h.id),
      };
    } catch (err) {
      console.error(`watch providers for ${h.id} failed:`, err instanceof Error ? err.message : err);
      return null;
    }
  });
  return found.filter((m): m is StreamingMovie => m !== null);
}
