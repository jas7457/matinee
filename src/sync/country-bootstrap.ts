/**
 * Bringing a country online (docs/country-plan.md §4.4). The daily sync reads every country from the TMDB details it fetches anyway, but
 * only refreshes a title when it is due (daily for new releases, weekly for old ones), and a brand-new country would be "first seen today"
 * for every title it has. So a country is switched on in three moves:
 *
 *  1. `sync: true` in src/lib/countries.ts: the daily jobs start writing its rows (with no "first seen" dates yet: it is bootstrapping).
 *  2. `pnpm sync:country-bootstrap CA`: re-reads every movie and show we hold once (resumable cursor in sync_state), so the country's rows
 *     exist now instead of within the week. Run the country's discovery too (`pnpm sync:backfill --country=CA`, `sync:theaters`,
 *     `sync:upcoming`, `pnpm sync`, `pnpm sync:tv`) to find titles that are only on its services.
 *  3. `pnpm sync:country-bootstrap CA --finish`: marks the country ready (from then on a new arrival is "first seen" that day, and
 *     notifications for it may be sent), records the day tracking started and refreshes the planner statistics.
 */
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { movies, shows, syncState } from "../db/schema";
import type { CountryCode } from "../lib/countries";
import { SYNC_CONFIG as CFG } from "./config";
import { readyKey, trackingKey, type SyncDb } from "./run";
import { syncShow } from "./tv";

export const bootstrapKey = (c: CountryCode) => `country_bootstrap:${c}`;

interface Cursor {
  startedAt: string;
  phase: "movies" | "shows" | "done";
  /** The last id read in this phase (ids are walked in ascending order). */
  lastId: number;
  stats: { movies: number; shows: number; failed: number };
}

export interface BootstrapSummary {
  done: boolean;
  phase: Cursor["phase"];
  movies: number;
  shows: number;
  failed: number;
}

const getCursor = async (db: SyncDb, c: CountryCode): Promise<Cursor | null> => ((await db.select().from(syncState).where(eq(syncState.key, bootstrapKey(c))))[0]?.value as Cursor | undefined) ?? null;
const setCursor = (db: SyncDb, c: CountryCode, value: Cursor) =>
  db.insert(syncState).values({ key: bootstrapKey(c), value }).onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });

/** Re-read every movie and show we hold (adult ones are skipped), resumable; `sync` is `syncMovie` (injected: run.ts imports this file's siblings). */
export async function runCountryBootstrap(
  db: SyncDb,
  country: CountryCode,
  sync: (db: SyncDb, id: number) => Promise<void>,
  opts: { deadline: number; syncShowFn?: (db: SyncDb, id: number) => Promise<void>; chunk?: number },
): Promise<BootstrapSummary> {
  const chunk = opts.chunk ?? CFG.detailsConcurrency;
  const showFn = opts.syncShowFn ?? ((d: SyncDb, id: number) => syncShow(d, id));
  const st: Cursor = (await getCursor(db, country)) ?? { startedAt: new Date().toISOString(), phase: "movies", lastId: 0, stats: { movies: 0, shows: 0, failed: 0 } };
  const summary = (): BootstrapSummary => ({ done: st.phase === "done", phase: st.phase, ...st.stats });

  while (st.phase !== "done" && Date.now() < opts.deadline) {
    const ids =
      st.phase === "movies"
        ? (await db.select({ id: movies.tmdbId }).from(movies).where(and(gt(movies.tmdbId, st.lastId), eq(movies.adult, false))).orderBy(asc(movies.tmdbId)).limit(chunk)).map((r) => r.id)
        : (await db.select({ id: shows.tmdbId }).from(shows).where(and(gt(shows.tmdbId, st.lastId), eq(shows.adult, false))).orderBy(asc(shows.tmdbId)).limit(chunk)).map((r) => r.id);
    if (!ids.length) {
      if (st.phase === "movies") {
        st.phase = "shows";
        st.lastId = 0;
      } else st.phase = "done";
      await setCursor(db, country, st);
      continue;
    }
    const results = await Promise.allSettled(ids.map((id) => (st.phase === "movies" ? sync(db, id) : showFn(db, id))));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") st.stats[st.phase as "movies" | "shows"]++;
      else {
        st.stats.failed++;
        console.error(`[bootstrap ${country}] ${st.phase} ${ids[i]} failed:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
    st.lastId = ids[ids.length - 1];
    if ((st.stats.movies + st.stats.shows) % (chunk * 10) < chunk) await setCursor(db, country, st);
  }
  await setCursor(db, country, st);
  return summary();
}

/** Mark the country ready: its first collection is done, so what arrives from now on is news. Idempotent. */
export async function finishCountryBootstrap(db: SyncDb, country: CountryCode, now = new Date()): Promise<{ trackingStarted: string; alreadyReady: boolean }> {
  const day = now.toISOString().slice(0, 10);
  const [ready] = await db.select().from(syncState).where(eq(syncState.key, readyKey(country)));
  if (ready) return { trackingStarted: String((await db.select().from(syncState).where(eq(syncState.key, trackingKey(country))))[0]?.value ?? day), alreadyReady: true };
  await db.insert(syncState).values({ key: trackingKey(country), value: day }).onConflictDoNothing();
  await db.insert(syncState).values({ key: readyKey(country), value: { at: now.toISOString() } }).onConflictDoNothing();
  return { trackingStarted: day, alreadyReady: false };
}

/**
 * Titles whose country rows disagree with their offers (marked available with no offer there: a sync from before the country existed
 * deletes every country's offers of a title it refreshes). Re-read them once; returns how many were repaired.
 */
export async function repairCountry(db: SyncDb, country: CountryCode, sync: (db: SyncDb, id: number) => Promise<void>, syncShowFn: (db: SyncDb, id: number) => Promise<void>, opts: { deadline: number; chunk?: number }): Promise<number> {
  const chunk = opts.chunk ?? CFG.detailsConcurrency;
  let repaired = 0;
  for (const kind of ["movie", "tv"] as const) {
    const rows = (await db.execute(
      kind === "movie"
        ? sql`select c.tmdb_id as id from title_country c where c.media_type = 'movie' and c.country = ${country} and c.is_available and not exists (select 1 from availability a where a.movie_id = c.tmdb_id and a.country = c.country)`
        : sql`select c.tmdb_id as id from title_country c where c.media_type = 'tv' and c.country = ${country} and c.is_available and not exists (select 1 from show_availability a where a.show_id = c.tmdb_id and a.country = c.country)`,
    )) as unknown as { id: number }[] | { rows: { id: number }[] };
    const ids = (Array.isArray(rows) ? rows : rows.rows).map((r) => Number(r.id));
    for (let i = 0; i < ids.length && Date.now() < opts.deadline; i += chunk) {
      await Promise.allSettled(ids.slice(i, i + chunk).map((id) => (kind === "movie" ? sync(db, id) : syncShowFn(db, id))));
      repaired += Math.min(chunk, ids.length - i);
    }
  }
  return repaired;
}
