import "server-only";
import { cacheLife } from "next/cache";
import { db } from "@/db";
import { loadSections, seedSimilarIds, type Page } from "./home-sections-data";
import type { CountryCode } from "./countries";
import type { SectionData, SectionKey } from "./home-sections";
import type { Thresholds } from "./movies-query";

/**
 * Cached lookups for the home carousel (`use cache`; the database handle can't be an argument, so these live apart from the testable
 * loader in home-sections-data.ts, which takes `db`). Nothing here is per user: Not interested and "already watched" are applied after.
 */


/** Seed → "more like it" ids, keyed by media, seed, language, the review thresholds (`hideRatings` rides in `t`) and the country (all part of the cache key); hours. A TMDB failure throws, so it isn't cached. */
export async function cachedSeedSimilarIds(media: "movie" | "tv", seed: { tmdbId: number; title: string; language: string | null }, t: Thresholds, country: CountryCode): Promise<number[]> {
  "use cache";
  cacheLife("hours");
  return seedSimilarIds(db, media, seed, t, country);
}

/** Trending / Popular for a signed-out visitor: the same for everybody with the same page, filters and country, so a few minutes of cache. */
export async function cachedPublicSections(page: Page, wanted: SectionKey[]): Promise<SectionData[]> {
  "use cache";
  cacheLife("minutes");
  return loadSections(db, page, wanted, null);
}
