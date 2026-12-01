import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every read of per-country data in the page / query layer must carry a country: a query that reads `availability`, `show_availability` or
 * `watch_links` without a `country` condition would mix countries (docs/country-plan.md §6). A cheap static guard: each such table use must be
 * followed, within the same statement, by a `country`; and the legacy US columns on `movies` / `shows` are not read by the pages at all
 * (drizzle names and raw SQL), in any file of the lib, the routes and the components.
 */
/** Every page-layer source file: the lib (minus the sync-only helpers), the app routes and the components. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/\.d\.ts$/.test(name) ? [p] : [];
  });
}
const FILES = ["src/lib", "src/app", "src/components"].flatMap(sources);
const TABLE_USE = /(?:\.from|\.innerJoin|\.leftJoin)\((availability|showAvailability|watchLinks)\b/g;
/** Legacy US columns that pages must not read (they read `title_country` for the viewer's country). */
const LEGACY = /\b(movies|shows)\.(isListed|isAvailable|homeReleaseDate|usTheatricalDate|usDigitalDate|usPhysicalDate|firstUsReleaseDate|inTheaters|inTheatersSince|upcomingHomeDate|upcomingTheatricalDate|upcomingHomeService|upcomingCheckedAt|inTheatersCheckedAt|firstSeenAvailable|contentRating)\b/g;
/** The same columns in raw SQL (`m.is_listed`, `movies.home_release_date`, ...). */
const LEGACY_SQL = /\b(?:movies|shows|m|s)\.(is_listed|is_available|home_release_date|us_theatrical_date|us_digital_date|us_physical_date|first_us_release_date|in_theaters|in_theaters_since|upcoming_home_date|upcoming_theatrical_date|first_seen_available|content_rating)\b/g;
/** Page-layer code that may name them on purpose (only the country-free year helper `movieFirstRelease`). */
const ALLOWED = new Set<string>(["src/lib/title-country-sql.ts"]); // `movieFirstRelease` itself

describe("country scoping of reads", () => {
  for (const file of FILES) {
    const src = readFileSync(file, "utf8");
    it(`${file}: every availability / links read has a country condition`, () => {
      const bad: string[] = [];
      for (const m of src.matchAll(TABLE_USE)) {
        const rest = src.slice(m.index!, m.index! + 700);
        // The statement ends at the first `;` or the next top-level `export` / `async function`.
        const stmt = rest.split(/;\n|\nexport |\nasync function |\nfunction /)[0];
        if (!/country/i.test(stmt)) bad.push(`${m[0]} at offset ${m.index}`);
      }
      expect(bad).toEqual([]);
    });
    it(`${file}: does not read the legacy US columns (drizzle or raw SQL)`, () => {
      if (ALLOWED.has(file)) return;
      const used = [...src.matchAll(LEGACY), ...src.matchAll(LEGACY_SQL)].map((m) => m[0]);
      expect(used).toEqual([]);
    });
  }
});
