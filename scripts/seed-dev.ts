/**
 * Fill the local PGlite database (./.pglite) with ~300 fake 2026 movies so the
 * Home page can be built without the sync job. Safe to re-run: it wipes the
 * movie tables first. Refuses to run against a real database.
 */
import { migrate } from "drizzle-orm/pglite/migrator";
import { createDb } from "../src/db/client";
import * as s from "../src/db/schema";

if (process.env.DATABASE_URL) {
  console.error("Refusing to seed: DATABASE_URL is set. This script only writes to local PGlite.");
  process.exit(1);
}

// Deterministic RNG so the seed is reproducible.
let state = 42;
const rnd = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];

const SERVICES = [
  { key: "netflix", name: "Netflix", featured: true, ids: [8, 1796] },
  { key: "prime-video", name: "Prime Video", featured: true, ids: [9] },
  { key: "apple-tv", name: "Apple TV", featured: true, ids: [350] },
  { key: "disney-plus", name: "Disney+", featured: true, ids: [337] },
  { key: "hbo-max", name: "HBO Max", featured: true, ids: [1899, 1825] },
  { key: "hulu", name: "Hulu", featured: true, ids: [15] },
  { key: "peacock", name: "Peacock", featured: false, ids: [386] },
  { key: "paramount-plus", name: "Paramount+", featured: false, ids: [531] },
  { key: "starz", name: "Starz", featured: false, ids: [43] },
  { key: "shudder", name: "Shudder", featured: false, ids: [99] },
  { key: "tubi", name: "Tubi", featured: false, ids: [73] },
  { key: "pluto-tv", name: "Pluto TV", featured: false, ids: [300] },
  { key: "roku-channel", name: "The Roku Channel", featured: false, ids: [207] },
  { key: "apple-tv-store", name: "Apple TV Store", featured: false, ids: [2] },
  { key: "amazon", name: "Amazon", featured: false, ids: [10] },
  { key: "fandango-at-home", name: "Fandango at Home", featured: false, ids: [7] },
  { key: "google-play", name: "Google Play Movies", featured: false, ids: [3] },
  { key: "youtube", name: "YouTube", featured: false, ids: [192] },
];
const SUB = ["netflix", "prime-video", "apple-tv", "disney-plus", "hbo-max", "hulu", "peacock", "paramount-plus", "starz", "shudder"];
const FREE = ["tubi", "pluto-tv", "roku-channel", "prime-video"];
const STORES = ["apple-tv-store", "amazon", "fandango-at-home", "google-play", "youtube"];

const GENRES = [
  [28, "Action"], [12, "Adventure"], [16, "Animation"], [35, "Comedy"], [80, "Crime"], [99, "Documentary"],
  [18, "Drama"], [10751, "Family"], [14, "Fantasy"], [36, "History"], [27, "Horror"], [10402, "Music"],
  [9648, "Mystery"], [10749, "Romance"], [878, "Science Fiction"], [53, "Thriller"], [10752, "War"], [37, "Western"],
] as const;

const A = ["Silent", "Last", "Midnight", "Broken", "Golden", "Hollow", "Crimson", "Paper", "Electric", "Distant", "Wild", "Iron", "Velvet", "Burning", "Lonely", "Second", "Final", "Neon", "Salt", "Glass", "Winter", "Black", "Quiet", "Savage", "Fading"];
const B = ["Harbor", "Orchard", "Signal", "Kingdom", "Season", "Letters", "Hour", "Frontier", "Garden", "Machine", "Tide", "Empire", "Witness", "Highway", "Echo", "Wedding", "Hotel", "Ritual", "Summer", "Heist", "Orbit", "Inheritance", "Lighthouse", "Detour", "Cabin"];
const FORMS: ((a: string, b: string) => string)[] = [
  (a, b) => `${a} ${b}`,
  (a, b) => `The ${a} ${b}`,
  (a, b) => `A ${a} ${b}`,
  (a, b) => `${b} of the ${a}`,
  (a, b) => `The ${b}`,
  (a, b) => `${a} ${b} II`,
  (a, b) => `An ${a} ${b}: Part One`,
];

const sortTitle = (t: string) => t.toLowerCase().replace(/^(the|a|an) /, "");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

async function main() {
  const db = createDb();
  await migrate(db as never, { migrationsFolder: "./drizzle" });

  for (const t of [s.availability, s.movieGenres, s.ratings, s.movies, s.providers, s.services, s.genres]) {
    await db.delete(t);
  }

  await db.insert(s.genres).values(GENRES.map(([id, name]) => ({ id, name })));
  await db.insert(s.services).values(
    SERVICES.map((v, i) => ({ key: v.key, name: v.name, isFeatured: v.featured, sortOrder: i * 10 })),
  );
  await db.insert(s.providers).values(
    SERVICES.flatMap((v) =>
      v.ids.map((id, i) => ({ id, name: i ? `${v.name} Standard with Ads` : v.name, serviceKey: v.key })),
    ),
  );
  const providerOf = (key: string) => SERVICES.find((v) => v.key === key)!.ids[0];

  const today = new Date();
  const start = new Date("2026-01-01T00:00:00Z");
  const span = Math.max(30, Math.floor((today.getTime() - start.getTime()) / 86400000));

  const movieRows: (typeof s.movies.$inferInsert)[] = [];
  const ratingRows: (typeof s.ratings.$inferInsert)[] = [];
  const genreRows: (typeof s.movieGenres.$inferInsert)[] = [];
  const offerRows: (typeof s.availability.$inferInsert)[] = [];
  const titles = new Set<string>();

  for (let i = 0; i < 300; i++) {
    const id = 900000 + i;
    let title: string;
    do title = pick(FORMS)(pick(A), pick(B));
    while (titles.has(title));
    titles.add(title);

    const theatrical = rnd() < 0.85 ? addDays(start, int(0, span - 90)) : null;
    const base = theatrical ?? addDays(start, int(0, span));
    const home = new Date(Math.min(addDays(base, int(14, 90)).getTime(), today.getTime()));

    movieRows.push({
      tmdbId: id,
      imdbId: `tt${9000000 + i}`,
      title,
      sortTitle: sortTitle(title),
      overview: "A placeholder synopsis for development data.",
      posterPath: null,
      runtime: int(72, 168),
      usTheatricalDate: theatrical ? iso(theatrical) : null,
      usDigitalDate: iso(home),
      firstUsReleaseDate: theatrical ? iso(theatrical) : iso(home),
      homeReleaseDate: iso(home),
      firstSeenAvailable: iso(home),
      isAvailable: true,
      isListed: true,
      tmdbPopularity: rnd() * 200,
      originalLanguage: rnd() < 0.8 ? "en" : pick(["es", "fr", "ko", "ja", "hi"]),
    });

    const gs = new Set<number>();
    for (let k = int(1, 3); k > 0; k--) gs.add(pick(GENRES)[0]);
    for (const g of gs) genreRows.push({ movieId: id, genreId: g });

    // Ratings, with edge cases.
    const r = rnd();
    const quality = Math.min(98, Math.max(8, Math.round(62 + (rnd() + rnd() + rnd() - 1.5) * 50)));
    const row: typeof s.ratings.$inferInsert = { movieId: id, fetchedAt: new Date() };
    if (r < 0.08) {
      // brand new: no scores at all
    } else if (r < 0.14) {
      Object.assign(row, { rtCritic: 100, rtCriticCount: 2, imdbRating: 7.4, imdbVotes: int(40, 300), rtAudience: 100, rtAudienceCount: int(5, 40) });
    } else if (r < 0.24) {
      Object.assign(row, { rtCritic: quality, rtCriticCount: int(3, 15), rtAudience: null, imdbRating: Math.round((quality / 10) * 10) / 10, imdbVotes: int(100, 900) });
    } else if (r < 0.3) {
      // critics only, audience/IMDb not in yet
      Object.assign(row, { rtCritic: quality, rtCriticCount: int(30, 150) });
    } else {
      Object.assign(row, {
        rtCritic: quality, rtCriticCount: int(20, 320),
        rtAudience: Math.min(99, Math.max(10, quality + int(-18, 18))), rtAudienceCount: int(500, 25000),
        imdbRating: Math.round(Math.min(9.2, Math.max(3.2, quality / 11 + 0.4 + rnd())) * 10) / 10,
        imdbVotes: int(1000, 280000),
        metacritic: Math.min(95, Math.max(20, quality + int(-12, 8))), metacriticCount: int(10, 60),
        letterboxd: Math.round((quality / 22 + 0.3) * 10) / 10, letterboxdVotes: int(500, 60000),
      });
    }
    ratingRows.push(row);

    // Availability: weighted mix.
    const offers = new Map<string, string>(); // `${service}:${type}`
    const add = (svc: string, type: string) => offers.set(`${svc}:${type}`, type);
    const roll = rnd();
    if (roll < 0.5) add(pick(SUB), "flatrate");
    if (roll < 0.15) add(pick(SUB), "flatrate");
    if (roll >= 0.5 && roll < 0.6) add(pick(FREE), rnd() < 0.5 ? "free" : "ads");
    if (roll >= 0.35 || offers.size === 0) {
      for (let k = int(1, 3); k > 0; k--) add(pick(STORES), "rent");
      if (rnd() < 0.7) for (let k = int(1, 3); k > 0; k--) add(pick(STORES), "buy");
    }
    for (const [k, type] of offers) {
      offerRows.push({ movieId: id, providerId: providerOf(k.split(":")[0]), type: type as never });
    }
  }

  const chunk = async <T,>(rows: T[], fn: (c: T[]) => Promise<unknown>) => {
    for (let i = 0; i < rows.length; i += 100) await fn(rows.slice(i, i + 100));
  };
  await chunk(movieRows, (c) => db.insert(s.movies).values(c));
  await chunk(ratingRows, (c) => db.insert(s.ratings).values(c));
  await chunk(genreRows, (c) => db.insert(s.movieGenres).values(c));
  await chunk(offerRows, (c) => db.insert(s.availability).values(c).onConflictDoNothing());

  console.log(`Seeded ${movieRows.length} movies, ${offerRows.length} offers into local PGlite.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
