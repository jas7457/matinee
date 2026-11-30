import "server-only";
import { cacheLife } from "next/cache";
import { db } from "@/db";
import { loadSections, seedSimilarIds } from "./home-sections-data";
import type { SectionData, SectionKey } from "./home-sections";
import type { MovieFilters } from "./movie-filters";
import type { Thresholds } from "./movies-query";
import type { ShowFilters } from "./show-filters";

/**
 * Cached lookups for the home carousel (`use cache`; the database handle can't be an argument, so these live apart from the testable
 * loader in home-sections-data.ts, which takes `db`). Nothing here is per user: Not interested and "already watched" are applied after.
 */

type Page = { scope: "home" | "theaters"; filters: MovieFilters } | { scope: "tv"; filters: ShowFilters };

/** Seed → "more like it" ids, keyed by media, seed, language and the review thresholds (`hideRatings` rides in `t`, so it is part of the cache key); hours. A TMDB failure throws, so it isn't cached. */
export async function cachedSeedSimilarIds(media: "movie" | "tv", seed: { tmdbId: number; title: string; language: string | null }, t: Thresholds): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  return seedSimilarIds(db, media, seed, t);
}

/** Trending / Popular for a signed-out visitor: the same for everybody with the same page and filters, so a few minutes of cache. */
export async function cachedPublicSections(page: Page, wanted: SectionKey[]): Promise<SectionData[]> {
  "use cache";
  cacheLife("minutes");
  return loadSections(db, page, wanted, null);
}
