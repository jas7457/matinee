/**
 * Back catalog ("Released: since 2000"): US movies from 2000 up to the year before `releaseCutoff` that are available on a US service
 * now and notable for their era (TMDB votes, `SYNC_CONFIG.eras`). The daily discover only reaches back to `releaseCutoff`, so this
 * step reads TMDB discover year by year (newest year first), fetches the movies we don't know yet (or whose details are stale and
 * not kept fresh by the main sync) with `syncMovie`, and lists them through the normal rules (`isListed`).
 *
 * Resumable: the cursor (year, page, collected ids, queue) lives in sync_state "backfill". Once every year is done it rests, and
 * re-scans after `backfill.rescanEveryDays` (to pick up movies that became notable or newly available). New releases are never
 * held up by it: it runs after them in every sync, with its own time share.
 *
 * Old movies are never "new at home": their home date is their real (historical) one, see `homeReleaseDate` in logic.ts.
 */
import { eq, inArray, sql } from "drizzle-orm";
import { movies, syncState } from "../db/schema";
import { REFERENCE_COUNTRY, type CountryCode } from "../lib/countries";
import * as tmdb from "../lib/tmdb";
import { SYNC_CONFIG as CFG } from "./config";
import { eraFor } from "./logic";
import type { SyncDb } from "./run";

/** The reference country keeps the original key; every other country has its own cursor. */
const keyOf = (country: CountryCode) => (country === REFERENCE_COUNTRY ? "backfill" : `backfill:${country}`);
const DAY_MS = 86_400_000;

interface BackfillState {
  startedAt: string;
  finishedAt: string | null;
  /** Year being worked on (counts down from the year before the new-release cutoff to `backfill.fromYear`). */
  year: number;
  /** Next discover page of that year. */
  page: number;
  /** The year's candidate list is complete and `queue` is what's left to fetch. */
  collected: boolean;
  /** Candidate ids found so far this year (while collecting). */
  ids: number[];
  queue: number[];
  /** `relistAll` ran for the new listing rules. */
  relisted: boolean;
  stats: { years: number; discovered: number; fetched: number; failed: number; skippedKnown: number };
}

export interface BackfillSummary {
  /** Every year is done (the step is resting until the next re-scan). */
  done: boolean;
  /** Year being worked on, or null when done. */
  year: number | null;
  /** Candidates of the current year still to fetch. */
  queued: number;
  fetched: number;
  failed: number;
  yearsDone: number;
  yearsTotal: number;
}

/** The first year the daily discover doesn't cover: back catalog = fromYear … this year − 1. */
export const lastBackfillYear = (cfg = CFG) => Number(cfg.releaseCutoff.slice(0, 4)) - 1;
export const yearsTotal = (cfg = CFG) => lastBackfillYear(cfg) - cfg.backfill.fromYear + 1;

/** TMDB votes a movie of this year needs to be fetched at all (the era's bar; the same bar `isListed` applies). */
export function minVotesForYear(year: number, cfg = CFG): number {
  return eraFor(`${year}-06-30`, cfg)?.minTmdbVotes ?? cfg.eras[cfg.eras.length - 1].minTmdbVotes;
}

/**
 * Which discover results are worth fetching: TMDB's date filter matches ANY US date in the year, so a 1975 film with a 2008 Blu-ray
 * shows up; its primary release date tells us it's too old to ever be listed.
 */
export function wantedCandidates(items: { id: number; release_date?: string }[], cfg = CFG): number[] {
  return items.filter((i) => !i.release_date || i.release_date >= cfg.listFrom).map((i) => i.id);
}

/** Of the year's candidates, the ones to fetch: unknown ones, plus known ones whose details aren't kept fresh by the main sync. */
export function toFetch(
  ids: number[],
  known: { id: number; isAvailable: boolean; detailsFetchedAt: Date | null }[],
  now: number,
  cfg = CFG,
): { fetch: number[]; skipped: number } {
  const knownBy = new Map(known.map((k) => [k.id, k]));
  const fresh = cfg.backfill.freshDetailsDays * DAY_MS;
  const out = ids.filter((id) => {
    const k = knownBy.get(id);
    if (!k) return true;
    if (k.isAvailable) return false; // the main sync re-checks it by era
    return !k.detailsFetchedAt || now - k.detailsFetchedAt.getTime() >= fresh;
  });
  return { fetch: out, skipped: ids.length - out.length };
}

async function load(db: SyncDb, key: string): Promise<BackfillState | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key));
  return (row?.value as BackfillState | undefined) ?? null;
}
async function save(db: SyncDb, key: string, st: BackfillState) {
  await db.insert(syncState).values({ key, value: st }).onConflictDoUpdate({ target: syncState.key, set: { value: st, updatedAt: new Date() } });
}

const fresh = (cfg = CFG): BackfillState => ({
  startedAt: new Date().toISOString(),
  finishedAt: null,
  year: lastBackfillYear(cfg),
  page: 1,
  collected: false,
  ids: [],
  queue: [],
  relisted: false,
  stats: { years: 0, discovered: 0, fetched: 0, failed: 0, skippedKnown: 0 },
});

export async function runBackfillSync(
  db: SyncDb,
  sync: (db: SyncDb, id: number) => Promise<void>,
  opts: { deadline: number; /** the one-time re-list of existing rows */ relistAll: (db: SyncDb) => Promise<number>; force?: boolean; /** Whose catalog: its watch providers decide what is discovered (default: the reference country). */ country?: CountryCode },
  cfg = CFG,
): Promise<BackfillSummary> {
  const country = opts.country ?? REFERENCE_COUNTRY;
  const KEY = keyOf(country);
  let st = await load(db, KEY);
  const due = !st || (st.finishedAt !== null && (opts.force || Date.now() - new Date(st.finishedAt).getTime() >= cfg.backfill.rescanEveryDays * DAY_MS));
  // The one-time re-list is about the reference country's old rules; other countries have nothing to re-list.
  if (!st || due) st = { ...fresh(cfg), relisted: country !== REFERENCE_COUNTRY || (st?.relisted ?? false) };
  const cur = st;
  const summary = (): BackfillSummary => ({
    done: cur.finishedAt !== null,
    year: cur.finishedAt ? null : cur.year,
    queued: cur.queue.length,
    fetched: cur.stats.fetched,
    failed: cur.stats.failed,
    yearsDone: cur.finishedAt ? yearsTotal(cfg) : lastBackfillYear(cfg) - cur.year,
    yearsTotal: yearsTotal(cfg),
  });
  if (st.finishedAt) return summary();

  // The listing rules reach back to 2000 now: re-evaluate every movie we already had (once).
  if (!st.relisted) {
    const changed = await opts.relistAll(db);
    console.log(`[backfill] re-listed existing movies: ${changed} changed`);
    st.relisted = true;
    await save(db, KEY, st);
  }

  while (st.year >= cfg.backfill.fromYear && Date.now() < opts.deadline) {
    // 1. collect the year's candidates (discover pages, most voted first).
    if (!st.collected) {
      const minVotes = minVotesForYear(st.year, cfg);
      let pages = 0;
      while (!st.collected && Date.now() < opts.deadline) {
        const res = await tmdb.discoverYear({ page: st.page, year: st.year, minVotes, country });
        const seen = new Set(st.ids);
        for (const id of wantedCandidates(res.results, cfg)) seen.add(id);
        st.ids = [...seen];
        if (st.page >= Math.min(res.total_pages, cfg.backfill.maxPagesPerYear)) st.collected = true;
        else st.page++;
        if (++pages % 5 === 0) await save(db, KEY, st);
      }
      if (!st.collected) {
        await save(db, KEY, st);
        break;
      }
      const known = st.ids.length
        ? await db
            // "Available" anywhere: the main sync re-checks a title available in any synced country.
            .select({ id: movies.tmdbId, isAvailable: sql<boolean>`(${movies.isAvailable} or exists (select 1 from title_country c where c.media_type = 'movie' and c.tmdb_id = ${movies.tmdbId} and c.is_available))`, detailsFetchedAt: movies.detailsFetchedAt })
            .from(movies)
            .where(inArray(movies.tmdbId, st.ids))
        : [];
      const pick = toFetch(st.ids, known, Date.now(), cfg);
      st.stats.discovered += st.ids.length;
      st.stats.skippedKnown += pick.skipped;
      st.queue = pick.fetch;
      st.ids = [];
      await save(db, KEY, st);
      console.log(`[backfill] ${st.year}: ${st.queue.length} to fetch (${pick.skipped} already known)`);
    }

    // 2. fetch them.
    let chunks = 0;
    while (st.queue.length && Date.now() < opts.deadline) {
      const chunk = st.queue.splice(0, cfg.detailsConcurrency);
      const results = await Promise.allSettled(chunk.map((id) => sync(db, id)));
      results.forEach((r, i) => {
        if (r.status === "fulfilled") cur.stats.fetched++;
        else {
          cur.stats.failed++;
          console.error(`[backfill] details failed for ${chunk[i]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
        }
      });
      if (++chunks % 5 === 0) await save(db, KEY, st);
    }
    if (st.queue.length) {
      await save(db, KEY, st);
      break;
    }
    // 3. next year.
    st.stats.years++;
    st.year--;
    st.page = 1;
    st.collected = false;
    await save(db, KEY, st);
  }

  if (st.year < cfg.backfill.fromYear) st.finishedAt = new Date().toISOString();
  await save(db, KEY, st);
  return summary();
}
