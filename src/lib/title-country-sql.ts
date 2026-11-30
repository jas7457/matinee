import { and, eq, type AnyColumn, type SQL } from "drizzle-orm";
import { titleCountry, type MediaType } from "../db/schema";
import type { CountryCode } from "./countries";

/**
 * The join condition to one country's row of a title (`title_country`): `from(movies).innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))`
 * for pages that list what is in the country, `leftJoin` for lookups by id (a title with no row there is just "not available there").
 */
export function tcOn(media: MediaType, tmdbId: AnyColumn | SQL, country: CountryCode): SQL {
  return and(eq(titleCountry.mediaType, media), eq(titleCountry.tmdbId, tmdbId as AnyColumn), eq(titleCountry.country, country))!;
}
