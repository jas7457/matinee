/**
 * "Coming soon" step of the sync (a step of every runSync call; also `pnpm sync:upcoming`). TMDB only.
 *
 *  1. Collect candidates (at most every ~12 h): TMDB /discover/movie for US theatrical / limited (types 2|3) and digital (type 4)
 *     releases from tomorrow to the configured windows, most popular first (a list stops once movies get unpopular), plus every
 *     movie we already show as upcoming (so a date TMDB removed or moved gets noticed), plus every tracked movie with an MDBList
 *     digital date (ahead or in the grace period) that isn't on any service yet (movies the theaters step found have no TMDB
 *     digital date to discover them by).
 *  2. syncMovie each one: it reads the movie's US release dates and stores the announced upcoming dates (`upcomingFields`,
 *     rules in upcoming-logic.ts), trailer key, poster palette, genres, … Skipped when details are fresh.
 *  3. When the queue is done, upcoming dates that have passed are cleared.
 *
 * Resumable: candidates and queue live in sync_state ("upcoming"). Dates that pass are also ignored by every query, so a missed
 * clean-up never shows a stale movie.
 */
import { and, eq, gte, inArray, isNotNull, lt, lte, or } from "drizzle-orm";
import { movies, syncState, titleCountry } from "../db/schema";
import { REFERENCE_COUNTRY, todayIn, type CountryCode } from "../lib/countries";
import * as tmdb from "../lib/tmdb";
import { SYNC_CONFIG as CFG } from "./config";
import type { SyncDb } from "./run";
import { shiftDay } from "./upcoming-logic";

/** The reference country keeps the original key; every other country has its own state. */
const keyOf = (country: CountryCode) => (country === REFERENCE_COUNTRY ? "upcoming" : `upcoming:${country}`);

interface UpcomingState {
  startedAt: string;
  ids: number[];
  queue: number[];
  done: boolean;
  stats: { collected: number; synced: number; failed: number; cleared: number; tmdbCalls: number };
}

export interface UpcomingSummary {
  collected: number;
  synced: number;
  failed: number;
  cleared: number;
  /** TMDB requests this step made (discover pages + one details call per movie synced). */
  tmdbCalls: number;
  /** Candidates still waiting (the sync isn't finished while this is > 0). */
  remaining: number;
  done: boolean;
}

/** Read a discover list page by page; stops at the last page, `maxPages`, or once a page's best movie is below the popularity floor. */
export async function readList(
  page: (n: number) => Promise<tmdb.TmdbDiscoverPage>,
  cfg = CFG.upcoming,
): Promise<{ ids: number[]; calls: number }> {
  const ids: number[] = [];
  let calls = 0;
  for (let p = 1; p <= cfg.maxPages; p++) {
    const res = await page(p);
    calls++;
    ids.push(...res.results.map((r) => r.id));
    const best = Math.max(0, ...res.results.map((r) => r.popularity ?? 0));
    if (p >= res.total_pages || best < cfg.stopBelowPopularity) break;
  }
  return { ids, calls };
}

/** Candidate ids from TMDB: theatrical openings and digital releases ahead. */
export async function collectCandidates(today: string, cfg = CFG.upcoming, country: CountryCode = REFERENCE_COUNTRY): Promise<{ theatrical: number[]; home: number[]; calls: number }> {
  const from = shiftDay(today, 1);
  const theatrical = await readList((p) => tmdb.discoverUpcoming({ page: p, releaseTypes: "2|3", from, to: shiftDay(today, cfg.theatricalWindowDays), country }), cfg);
  const home = await readList((p) => tmdb.discoverUpcoming({ page: p, releaseTypes: "4", from, to: shiftDay(today, cfg.homeWindowDays), country }), cfg);
  return { theatrical: theatrical.ids, home: home.ids, calls: theatrical.calls + home.calls };
}

/**
 * Tracked movies with an MDBList digital date from the grace period to the home window that aren't on any service: they join
 * the candidates (their date may be the only one anyone announced), and `upcomingFields` decides whether they are notable.
 */
export async function mdblistCandidates(db: SyncDb, today: string, cfg = CFG.upcoming): Promise<number[]> {
  const rows = await db
    .select({ id: movies.tmdbId })
    .from(movies)
    .where(
      and(
        isNotNull(movies.mdblistDigitalDate),
        gte(movies.mdblistDigitalDate, shiftDay(today, -cfg.arrivalGraceDays)),
        lte(movies.mdblistDigitalDate, shiftDay(today, cfg.homeWindowDays)),
        eq(movies.isAvailable, false),
        eq(movies.adult, false),
        isNotNull(movies.posterPath),
      ),
    );
  return rows.map((r) => r.id);
}

async function getState(db: SyncDb, country: CountryCode): Promise<UpcomingState | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, keyOf(country)));
  return (row?.value as UpcomingState | undefined) ?? null;
}
async function setState(db: SyncDb, country: CountryCode, value: UpcomingState) {
  await db
    .insert(syncState)
    .values({ key: keyOf(country), value })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}

/** Clear upcoming dates whose grace period is over (more than `arrivalGraceDays` ago). Returns how many movies changed. */
export async function clearPassed(db: SyncDb, today: string, country: CountryCode = REFERENCE_COUNTRY): Promise<number> {
  const cutoff = shiftDay(today, -CFG.upcoming.arrivalGraceDays);
  if (country !== REFERENCE_COUNTRY) {
    const rows = await db
      .select({ id: titleCountry.tmdbId, t: titleCountry.upcomingTheatricalDate, h: titleCountry.upcomingHomeDate })
      .from(titleCountry)
      .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.country, country), or(and(isNotNull(titleCountry.upcomingTheatricalDate), lt(titleCountry.upcomingTheatricalDate, cutoff)), and(isNotNull(titleCountry.upcomingHomeDate), lt(titleCountry.upcomingHomeDate, cutoff)))));
    for (const r of rows) {
      const t = r.t && r.t < cutoff;
      const h = r.h && r.h < cutoff;
      await db
        .update(titleCountry)
        .set({ ...(t ? { upcomingTheatricalDate: null } : {}), ...(h ? { upcomingHomeDate: null, upcomingHomeService: null, upcomingHomeFallback: false } : {}) })
        .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, r.id), eq(titleCountry.country, country)));
    }
    return rows.length;
  }
  const rows = await db
    .select({ id: movies.tmdbId, t: movies.upcomingTheatricalDate, h: movies.upcomingHomeDate })
    .from(movies)
    .where(or(and(isNotNull(movies.upcomingTheatricalDate), lt(movies.upcomingTheatricalDate, cutoff)), and(isNotNull(movies.upcomingHomeDate), lt(movies.upcomingHomeDate, cutoff))));
  for (const r of rows) {
    const t = r.t && r.t < cutoff;
    const h = r.h && r.h < cutoff;
    await db
      .update(movies)
      .set({
        ...(t ? { upcomingTheatricalDate: null } : {}),
        ...(h ? { upcomingHomeDate: null, upcomingHomeService: null } : {}),
      })
      .where(eq(movies.tmdbId, r.id));
  }
  return rows.length;
}

export async function runUpcomingSync(
  db: SyncDb,
  sync: (db: SyncDb, id: number) => Promise<void>,
  opts: { deadline: number; now?: Date; collect?: typeof collectCandidates; /** Re-fetch every candidate even if its details are fresh (first run after a deploy). */ refetch?: boolean; /** Whose announced dates (default: the reference country). */ country?: CountryCode },
): Promise<UpcomingSummary> {
  const country = opts.country ?? REFERENCE_COUNTRY;
  const now = opts.now ?? new Date();
  const today = todayIn(country, now);
  let st = await getState(db, country);
  const age = st ? now.getTime() - new Date(st.startedAt).getTime() : Infinity;
  if (!st || (st.done && age > CFG.upcoming.recheckGapMs) || (!st.done && age > 2 * 86_400_000)) {
    const c = await (opts.collect ?? collectCandidates)(today, undefined, country);
    // Movies we already show as upcoming are re-checked too: TMDB may have moved or removed their date.
    const known =
      country === REFERENCE_COUNTRY
        ? await db.select({ id: movies.tmdbId }).from(movies).where(or(isNotNull(movies.upcomingTheatricalDate), isNotNull(movies.upcomingHomeDate)))
        : await db
            .select({ id: titleCountry.tmdbId })
            .from(titleCountry)
            .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.country, country), or(isNotNull(titleCountry.upcomingTheatricalDate), isNotNull(titleCountry.upcomingHomeDate))));
    // MDBList's digital date is reference-country data: its candidates are found by that country's step.
    const ids = [...new Set([...c.theatrical, ...c.home, ...known.map((k) => k.id), ...(country === REFERENCE_COUNTRY ? await mdblistCandidates(db, today) : [])])];
    st = {
      startedAt: now.toISOString(),
      ids,
      queue: [...ids],
      done: false,
      stats: { collected: ids.length, synced: 0, failed: 0, cleared: 0, tmdbCalls: c.calls ?? 0 },
    };
    await setState(db, country, st);
  }
  const summary = (): UpcomingSummary => ({ ...st!.stats, remaining: st!.queue.length, done: st!.done });
  if (st.done) return summary();

  const fresh = new Date(now.getTime() - (opts.refetch ? 0 : CFG.upcoming.freshDetailsMs));
  let chunks = 0;
  while (st.queue.length && Date.now() < opts.deadline) {
    const chunk = st.queue.splice(0, CFG.detailsConcurrency);
    const have = await db.select({ id: movies.tmdbId, at: movies.detailsFetchedAt }).from(movies).where(inArray(movies.tmdbId, chunk));
    const isFresh = new Set(have.filter((h) => h.at && h.at > fresh).map((h) => h.id));
    const results = await Promise.allSettled(chunk.map((id) => (isFresh.has(id) ? Promise.resolve() : sync(db, id))));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        st!.stats.synced++;
        if (!isFresh.has(chunk[i])) st!.stats.tmdbCalls++;
      } else {
        st!.stats.failed++;
        console.error(`upcoming details failed for ${chunk[i]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
    if (++chunks % 5 === 0) await setState(db, country, st);
  }
  if (st.queue.length === 0) {
    st.stats.cleared = await clearPassed(db, today, country);
    st.done = true;
  }
  await setState(db, country, st);
  return summary();
}
