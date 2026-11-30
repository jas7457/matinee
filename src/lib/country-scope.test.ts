import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Every read of per-country data in the page / query layer must carry a country: a query that reads `availability`, `show_availability` or
 * `watch_links` without a `country` condition would mix countries (docs/country-plan.md §6). A cheap static guard: each such table use must be
 * followed, within the same statement, by a `country`; and the legacy US columns on `movies` / `shows` are not read by the pages at all.
 */
const FILES = [
  "src/lib/movies-query.ts",
  "src/lib/shows-query.ts",
  "src/lib/search-db.ts",
  "src/lib/activity.ts",
  "src/lib/person-db.ts",
  "src/lib/home-sections-data.ts",
  "src/lib/smart-list-data.ts",
  "src/lib/lists.ts",
  "src/lib/series-view.ts",
  "src/lib/titles.ts",
];
const TABLE_USE = /(?:\.from|\.innerJoin|\.leftJoin)\((availability|showAvailability|watchLinks)\b/g;
/** Legacy US columns that pages must not read (they read `title_country` for the viewer's country). */
const LEGACY = /\b(movies|shows)\.(isListed|isAvailable|homeReleaseDate|usTheatricalDate|usDigitalDate|usPhysicalDate|inTheaters|inTheatersSince|upcomingHomeDate|upcomingTheatricalDate|upcomingHomeService|firstSeenAvailable|contentRating)\b/g;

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
    it(`${file}: does not read the legacy US columns`, () => {
      const used = [...src.matchAll(LEGACY)].map((m) => m[0]);
      // The ones that stay global on purpose: the headline release date of a movie (page title) is read by name below.
      expect(used).toEqual([]);
    });
  }
});
