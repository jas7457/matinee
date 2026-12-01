import { and, eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { movies, titleCountry, type MediaType } from "../db/schema";
import type { CountryCode } from "./countries";

/**
 * The join condition to one country's row of a title (`title_country`): `from(movies).innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))`
 * for pages that list what is in the country, `leftJoin` for lookups by id (a title with no row there is just "not available there").
 */
export function tcOn(media: MediaType, tmdbId: AnyColumn | SQL, country: CountryCode): SQL {
  return and(eq(titleCountry.mediaType, media), eq(titleCountry.tmdbId, tmdbId as AnyColumn), eq(titleCountry.country, country))!;
}

/**
 * The year-level fact "when did this movie first come out": the reference country's first release, else the earliest one any country has.
 * Country-free on purpose (titles in a list, a page's metadata): a movie only Canada knows still has a year. The pages' dates and
 * availability read `title_country` of the viewer's country instead (country-scope.test.ts guards that).
 */
export const movieFirstRelease = sql<string | null>`coalesce(${movies.firstUsReleaseDate}, (select min(c.first_release_date) from title_country c where c.media_type = 'movie' and c.tmdb_id = ${movies.tmdbId}))`;
