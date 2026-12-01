/**
 * SQL fragments for "in ANY synced country" questions the sync asks about a title (which movies are worth keeping, rating, re-checking):
 * the pages ask per country (`title_country` joined for the viewer's country); the sync's queues care about the title anywhere.
 * (The legacy columns on `movies` / `shows` are the reference country's only; its `title_country` row mirrors them, so these cover it too.)
 * Conditions passed to `anyMovieRow` may use the `titleCountry` columns of drizzle (the subquery is `from title_country`, unaliased).
 */
import { sql, type SQL } from "drizzle-orm";
import { movies, shows, userSettings } from "../db/schema";
import { DEFAULT_COUNTRY, selectableCountries } from "../lib/countries";

/** Some country's row of this movie satisfies `cond`. */
export const anyMovieRow = (cond: SQL) => sql`exists (select 1 from title_country where title_country.media_type = 'movie' and title_country.tmdb_id = ${movies.tmdbId} and ${cond})`;
export const anyShowRow = (cond: SQL) => sql`exists (select 1 from title_country where title_country.media_type = 'tv' and title_country.tmdb_id = ${shows.tmdbId} and ${cond})`;

export const movieListedAnywhere = anyMovieRow(sql`title_country.is_listed`);
export const movieAvailableAnywhere = anyMovieRow(sql`title_country.is_available`);
export const movieInTheatersAnywhere = anyMovieRow(sql`title_country.in_theaters`);
export const movieUpcomingAnywhere = anyMovieRow(sql`(title_country.upcoming_theatrical_date is not null or title_country.upcoming_home_date is not null)`);
/** An announced theatrical / home date ahead of `today` in some country. */
export const movieUpcomingAheadAnywhere = (today: string) => anyMovieRow(sql`(title_country.upcoming_theatrical_date > ${today} or title_country.upcoming_home_date > ${today})`);
export const showListedAnywhere = anyShowRow(sql`title_country.is_listed`);
export const showAvailableAnywhere = anyShowRow(sql`title_country.is_available`);

/** The earliest home release date the movie has in any country (the reference country's own first). */
export const movieHomeAnywhere = sql<string | null>`coalesce(${movies.homeReleaseDate}, (select min(title_country.home_release_date) from title_country where title_country.media_type = 'movie' and title_country.tmdb_id = ${movies.tmdbId}))`;
/** The earliest first release date of the movie in any country. */
export const movieFirstReleaseAnywhere = sql<string | null>`coalesce(${movies.firstUsReleaseDate}, (select min(title_country.first_release_date) from title_country where title_country.media_type = 'movie' and title_country.tmdb_id = ${movies.tmdbId}))`;

/**
 * The country a person is notified about: their setting when it is a country people can still pick, else the default: the same answer
 * `getCountry()` gives them on the pages (a setting for a country that was switched off must not keep notifying about it). Joins `user_settings`.
 */
export const personCountry = () =>
  sql<string>`coalesce(case when ${userSettings.country} in (${sql.join(selectableCountries().map((c) => sql`${c}`), sql`, `)}) then ${userSettings.country} end, ${DEFAULT_COUNTRY})`;
