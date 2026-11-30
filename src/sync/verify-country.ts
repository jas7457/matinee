/**
 * Read-only parity check for the per-country tables (docs/country-plan.md): until the cleanup step the legacy `movies` / `shows` columns
 * are the truth for the US and `title_country(US)` mirrors them (database triggers). This counts, column by column, the titles where the two
 * differ, plus rows that exist on only one side and availability rows without a valid country. Used by `pnpm verify:country` (prod, before and
 * after each deploy of the migration steps) and by the tests.
 */
import { sql } from "drizzle-orm";
import type { SyncDb } from "./run";

export interface ParityReport {
  movies: number;
  shows: number;
  titleCountryUs: number;
  /** Titles without a US row, and US rows without a title. */
  missing: number;
  orphans: number;
  /** column → how many titles differ. */
  mismatches: Record<string, number>;
  /** Per country and media type: rows, available, listed (what the pages will show). */
  countries: { country: string; mediaType: string; rows: number; available: number; listed: number }[];
  /**
   * Things that should never happen, by name: rows marked available without any offer, offers of a title that has no row for that country,
   * a borrowed-date flag without a date, a listed title that isn't available (movies; shows may be listed on an announced premiere).
   */
  anomalies: Record<string, number>;
  ok: boolean;
}

const MOVIE_COLS: [string, string][] = [
  ["is_available", "is_available"],
  ["is_listed", "is_listed"],
  ["first_seen_available", "first_seen_available"],
  ["us_theatrical_date", "theatrical_date"],
  ["us_digital_date", "digital_date"],
  ["us_physical_date", "physical_date"],
  ["first_us_release_date", "first_release_date"],
  ["home_release_date", "home_release_date"],
  ["in_theaters", "in_theaters"],
  ["in_theaters_since", "in_theaters_since"],
  ["upcoming_theatrical_date", "upcoming_theatrical_date"],
  ["upcoming_home_date", "upcoming_home_date"],
  ["upcoming_home_service", "upcoming_home_service"],
];
const SHOW_COLS: [string, string][] = [
  ["is_available", "is_available"],
  ["is_listed", "is_listed"],
  ["first_seen_available", "first_seen_available"],
  ["content_rating", "certification"],
];

const num = (r: { rows?: unknown[] } | unknown[]): number => {
  const rows = (Array.isArray(r) ? r : (r as { rows: unknown[] }).rows) as { n: string | number }[];
  return Number(rows[0]?.n ?? 0);
};

export async function verifyCountryParity(db: SyncDb): Promise<ParityReport> {
  const count = async (q: ReturnType<typeof sql>) => num(await db.execute(q));
  const mismatches: Record<string, number> = {};
  for (const [kind, table, cols] of [["movie", "movies", MOVIE_COLS], ["tv", "shows", SHOW_COLS]] as const) {
    for (const [legacy, tc] of cols) {
      const n = await count(
        sql.raw(
          `select count(*) as n from ${table} t join title_country c on c.media_type = '${kind}' and c.tmdb_id = t.tmdb_id and c.country = 'US' where t.${legacy} is distinct from c.${tc}`,
        ),
      );
      if (n) mismatches[`${kind}.${legacy}`] = n;
    }
  }
  const movies = await count(sql`select count(*) as n from movies`);
  const shows = await count(sql`select count(*) as n from shows`);
  const titleCountryUs = await count(sql`select count(*) as n from title_country where country = 'US'`);
  const missing =
    (await count(sql`select count(*) as n from movies m where not exists (select 1 from title_country c where c.media_type = 'movie' and c.tmdb_id = m.tmdb_id and c.country = 'US')`)) +
    (await count(sql`select count(*) as n from shows s where not exists (select 1 from title_country c where c.media_type = 'tv' and c.tmdb_id = s.tmdb_id and c.country = 'US')`));
  const orphans =
    (await count(sql`select count(*) as n from title_country c where c.media_type = 'movie' and not exists (select 1 from movies m where m.tmdb_id = c.tmdb_id)`)) +
    (await count(sql`select count(*) as n from title_country c where c.media_type = 'tv' and not exists (select 1 from shows s where s.tmdb_id = c.tmdb_id)`));
  const rowsOf = async (q: ReturnType<typeof sql>): Promise<unknown[]> => {
    const r = await db.execute(q);
    return Array.isArray(r) ? r : (r as { rows: unknown[] }).rows;
  };
  const countries = ((await rowsOf(sql`select country, media_type, count(*) as rows, count(*) filter (where is_available) as available, count(*) filter (where is_listed) as listed from title_country group by 1, 2 order by 1, 2`)) as { country: string; media_type: string; rows: string | number; available: string | number; listed: string | number }[]).map((r) => ({
    country: r.country,
    mediaType: r.media_type,
    rows: Number(r.rows),
    available: Number(r.available),
    listed: Number(r.listed),
  }));
  const anomalies: Record<string, number> = {};
  const check = async (name: string, q: ReturnType<typeof sql>) => {
    const n = await count(q);
    if (n) anomalies[name] = n;
  };
  await check("movie available without an offer", sql`select count(*) as n from title_country c where c.media_type = 'movie' and c.is_available and not exists (select 1 from availability a where a.movie_id = c.tmdb_id and a.country = c.country)`);
  await check("show available without an offer", sql`select count(*) as n from title_country c where c.media_type = 'tv' and c.is_available and not exists (select 1 from show_availability a where a.show_id = c.tmdb_id and a.country = c.country)`);
  await check("movie offers without a row for the country", sql`select count(*) as n from (select distinct movie_id, country from availability) a where not exists (select 1 from title_country c where c.media_type = 'movie' and c.tmdb_id = a.movie_id and c.country = a.country)`);
  await check("show offers without a row for the country", sql`select count(*) as n from (select distinct show_id, country from show_availability) a where not exists (select 1 from title_country c where c.media_type = 'tv' and c.tmdb_id = a.show_id and c.country = a.country)`);
  await check("borrowed home date without a date", sql`select count(*) as n from title_country where home_date_fallback and home_release_date is null`);
  await check("borrowed announced date without a date", sql`select count(*) as n from title_country where upcoming_home_fallback and upcoming_home_date is null`);
  await check("movie listed but not available", sql`select count(*) as n from title_country where media_type = 'movie' and is_listed and not is_available`);
  await check("country that is not two upper-case letters", sql`select count(*) as n from title_country where country !~ '^[A-Z]{2}$'`);
  return { movies, shows, titleCountryUs, missing, orphans, mismatches, countries, anomalies, ok: missing === 0 && orphans === 0 && Object.keys(mismatches).length === 0 && Object.keys(anomalies).length === 0 };
}
