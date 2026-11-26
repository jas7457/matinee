/** Shared fixtures for the TV tracking tests (PGlite). */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";
import type { SyncDb } from "../sync/run";
import type { TmdbTvSeason, TmdbTvSeasonDetails } from "../lib/tmdb";
import { storeShowSeasons } from "../sync/tv-seasons";

export async function makeDb(name: string): Promise<SyncDb> {
  const d = drizzle(mkdtempSync(join(tmpdir(), `pg-${name}-`)), { schema });
  await migrate(d, { migrationsFolder: "./drizzle" });
  return d as unknown as SyncDb;
}

export const mkUser = (db: SyncDb, id: string, services?: string[]) =>
  db
    .insert(schema.user)
    .values({ id, name: id, email: `${id}@x.example` })
    .onConflictDoNothing()
    .then(() => (services ? db.insert(schema.userSettings).values({ userId: id, services }).onConflictDoUpdate({ target: schema.userSettings.userId, set: { services } }) : undefined));

export const mkShow = (db: SyncDb, id: number, over: Partial<typeof schema.shows.$inferInsert> = {}) =>
  db
    .insert(schema.shows)
    .values({ tmdbId: id, name: `Show ${id}`, sortName: `show ${id}`, status: "Returning Series", numberOfSeasons: 2, ...over })
    .onConflictDoUpdate({ target: schema.shows.tmdbId, set: { name: `Show ${id}`, ...over } });

/** TMDB-shaped seasons: `{ 1: ["2025-01-01", …], 2: […] }` = air dates per episode. */
export function tmdbSeasons(spec: Record<number, (string | null)[]>, opts: { dates?: Record<number, string | null> } = {}) {
  const seasons: TmdbTvSeason[] = [];
  const details = new Map<number, TmdbTvSeasonDetails>();
  for (const [k, dates] of Object.entries(spec)) {
    const n = Number(k);
    const first = dates.filter((d): d is string => !!d).sort()[0] ?? null;
    const air = opts.dates && n in opts.dates ? opts.dates[n] : first;
    seasons.push({ season_number: n, name: n === 0 ? "Specials" : `Season ${n}`, air_date: air, episode_count: dates.length, poster_path: null });
    details.set(n, { season_number: n, name: n === 0 ? "Specials" : `Season ${n}`, air_date: air, episodes: dates.map((d, i) => ({ season_number: n, episode_number: i + 1, name: `Ep ${n}x${i + 1}`, air_date: d, runtime: 45, still_path: null, overview: `Overview ${n}x${i + 1}` })) });
  }
  return { seasons, details };
}

/** A fake `tmdb.getTvSeasons` serving `data` (mutable between calls), recording requests. */
export function fakeTmdb(data: Record<number, ReturnType<typeof tmdbSeasons>>) {
  const calls: { id: number; nums: number[] }[] = [];
  const fn = async (id: number, nums: number[]) => {
    calls.push({ id, nums });
    const d = data[id];
    if (!d) {
      const { TmdbError } = await import("../lib/tmdb");
      throw new TmdbError("TMDB 404", 404);
    }
    return { seasons: d.seasons, details: new Map(nums.filter((n) => d.details.has(n)).map((n) => [n, d.details.get(n)!] as const)) };
  };
  return Object.assign(fn, { calls });
}

/** Store seasons + episodes straight into the cache (the first store is the baseline). */
export async function seedSeasons(db: SyncDb, showId: number, spec: Record<number, (string | null)[]>, now = new Date()) {
  const t = tmdbSeasons(spec);
  await storeShowSeasons(db, showId, t.seasons, t.details, now);
}
