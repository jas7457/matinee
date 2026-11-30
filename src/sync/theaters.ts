/**
 * "In theaters" step of the sync (a step of every runSync call; also `pnpm sync:theaters`).
 *
 *  1. Collect candidates (at most every ~12 h): TMDB's US /movie/now_playing (all pages) plus /discover/movie for US
 *     theatrical / limited releases in the last 60 days (wide and limited releases now_playing misses).
 *  2. syncMovie each one (dates, palette, trailer, availability), skipping movies the main sync just refreshed, and set the
 *     flag as each one is done (so ratings and the page pick them up early).
 *  3. When every candidate is done, clear the flag on movies that dropped out of the lists.
 *
 * Resumable: the candidate list and the queue live in sync_state ("theaters"). The flag is independent of is_listed (a movie
 * can be in theaters AND at home).
 */
import { and, eq, gte, inArray, isNull, lte, notInArray, or } from "drizzle-orm";
import { movies, ratings, syncState, titleCountry } from "../db/schema";
import { REFERENCE_COUNTRY, todayIn, type CountryCode } from "../lib/countries";
import { addDays } from "../lib/format";
import { tcOn } from "../lib/title-country-sql";
import * as tmdb from "../lib/tmdb";
import { SYNC_CONFIG as CFG } from "./config";
import { newReleaseImdbVotes } from "./logic";
import type { SyncDb } from "./run";

/** The reference country keeps the original key; every other country has its own state. */
const keyOf = (country: CountryCode) => (country === REFERENCE_COUNTRY ? "theaters" : `theaters:${country}`);

interface TheatersState {
  startedAt: string;
  /** Every candidate id. */
  ids: number[];
  /** The ones TMDB lists as now playing (the rest came from discover only). */
  nowPlaying: number[];
  queue: number[];
  done: boolean;
  stats: { collected: number; synced: number; failed: number; flagged: number; cleared: number };
}

export interface TheatersSummary {
  collected: number;
  synced: number;
  failed: number;
  flagged: number;
  cleared: number;
  /** Candidates still waiting (the sync isn't finished while this is > 0). */
  remaining: number;
  done: boolean;
}

const dayNumber = (d: string) => Date.parse(d + "T00:00:00Z") / 86_400_000;
const daysAgo = (d: string, today: string) => Math.round(dayNumber(today) - dayNumber(d));
const shift = (d: string, n: number) => new Date((dayNumber(d) + n) * 86_400_000).toISOString().slice(0, 10);

export interface TheatersInput {
  adult: boolean;
  runtime: number | null;
  usTheatricalDate: string | null;
  tmdbVoteCount: number | null;
  tmdbPopularity: number | null;
  imdbVotes?: number | null;
  /** Home status (optional): a movie that hasn't gone home yet is probably still playing, see `isInTheaters`. */
  usDigitalDate?: string | null;
  usPhysicalDate?: string | null;
  isAvailable?: boolean;
}

/**
 * Is this movie in US theaters now? `seen` = it appeared in this run's now-playing list; `seenInDiscover` = in the discover list.
 * Needs a US theatrical date within the window (shorter for movies only discover found that are already at home: they may have left),
 * isn't adult, runtime ≥ 60 (or unknown), and passes the light junk filter: TMDB votes, popularity, or IMDb votes (the same
 * IMDb bar as At Home's newest era, `newReleaseImdbVotes`: a small release with a real audience elsewhere, e.g. 1,600 IMDb votes
 * but 9 TMDB votes). IMDb votes come from the ratings, which can arrive after the first look: see `reflagTheaters`.
 */
export function isInTheaters(
  m: TheatersInput,
  seen: { nowPlaying: boolean; discover: boolean },
  today: string,
  cfg = CFG.theaters,
): boolean {
  if (!seen.nowPlaying && !seen.discover) return false;
  if (m.adult || !m.usTheatricalDate) return false;
  const ago = daysAgo(m.usTheatricalDate, today);
  if (ago < 0) return false; // not opened yet
  // Movies only discover found may have left already, so they get a shorter window (`discoverOnlyDays`), unless they haven't gone home
  // yet (no US digital / physical date up to today, not on a service): a long limited-then-wide run (California Schemin') still counts,
  // up to what discover reads (`discoverWindowDays`).
  const goneHome = m.isAvailable === true || [m.usDigitalDate, m.usPhysicalDate].some((d) => !!d && d <= today);
  const discoverDays = goneHome ? cfg.discoverOnlyDays : cfg.discoverWindowDays;
  if (ago > (seen.nowPlaying ? cfg.windowDays : Math.min(discoverDays, cfg.windowDays))) return false;
  if (m.runtime && m.runtime > 0 && m.runtime < cfg.minRuntime) return false;
  return (m.tmdbVoteCount ?? 0) >= cfg.minTmdbVotes || (m.tmdbPopularity ?? 0) >= cfg.minPopularity || (m.imdbVotes ?? 0) >= newReleaseImdbVotes();
}

/** Candidate ids from TMDB: [now playing, discover]. Pages are read in order, so a failure part-way throws. */
export async function collectCandidates(today: string, cfg = CFG.theaters, country: CountryCode = REFERENCE_COUNTRY): Promise<{ nowPlaying: number[]; discover: number[] }> {
  const readAll = async (page: (n: number) => Promise<tmdb.TmdbDiscoverPage>) => {
    const ids: number[] = [];
    for (let p = 1; p <= cfg.maxPages; p++) {
      const res = await page(p);
      ids.push(...res.results.map((r) => r.id));
      if (p >= res.total_pages) break;
    }
    return ids;
  };
  const from = shift(today, -cfg.discoverWindowDays);
  const nowPlaying = await readAll((p) => tmdb.nowPlayingMovies(p, country));
  const discover = await readAll((p) => tmdb.discoverTheatrical({ page: p, from, to: today, country }));
  return { nowPlaying, discover };
}

async function getState(db: SyncDb, country: CountryCode): Promise<TheatersState | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, keyOf(country)));
  return (row?.value as TheatersState | undefined) ?? null;
}
async function setState(db: SyncDb, country: CountryCode, value: TheatersState) {
  await db
    .insert(syncState)
    .values({ key: keyOf(country), value })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}

/**
 * Set / clear the flag for these movies (which must have rows) in one country. The reference country's flag lives on `movies` (its
 * `title_country` row mirrors it); another country's is its own row, which `syncMovie` writes when the title has a date or an offer there
 * (a candidate without a row there cannot be in its theaters). Returns how many ended up flagged.
 */
export async function applyFlags(db: SyncDb, ids: number[], nowPlaying: Set<number>, today: string, now = new Date(), country: CountryCode = REFERENCE_COUNTRY): Promise<number> {
  if (!ids.length) return 0;
  let flagged = 0;
  if (country === REFERENCE_COUNTRY) {
    const found = await db
      .select({ m: movies, imdbVotes: ratings.imdbVotes })
      .from(movies)
      .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
      .where(inArray(movies.tmdbId, ids));
    for (const { m, imdbVotes } of found) {
      const on = isInTheaters({ ...m, imdbVotes }, { nowPlaying: nowPlaying.has(m.tmdbId), discover: true }, today);
      if (on) flagged++;
      await db
        .update(movies)
        .set({ inTheaters: on, inTheatersSince: on ? (m.inTheatersSince ?? today) : null, inTheatersCheckedAt: now })
        .where(eq(movies.tmdbId, m.tmdbId));
    }
    return flagged;
  }
  const found = await db
    .select({ m: movies, c: titleCountry, imdbVotes: ratings.imdbVotes })
    .from(movies)
    .innerJoin(titleCountry, tcOn("movie", movies.tmdbId, country))
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(inArray(movies.tmdbId, ids));
  for (const { m, c, imdbVotes } of found) {
    const input = { ...m, imdbVotes, usTheatricalDate: c.theatricalDate, usDigitalDate: c.digitalDate, usPhysicalDate: c.physicalDate, isAvailable: c.isAvailable };
    const on = isInTheaters(input, { nowPlaying: nowPlaying.has(m.tmdbId), discover: true }, today);
    if (on) flagged++;
    await db
      .update(titleCountry)
      .set({ inTheaters: on, inTheatersSince: on ? (c.inTheatersSince ?? today) : null, inTheatersCheckedAt: now })
      .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.tmdbId, m.tmdbId), eq(titleCountry.country, country)));
  }
  return flagged;
}

/**
 * Re-evaluate the flag of movies from the current candidate lists that aren't flagged yet, after their ratings arrived (IMDb votes
 * can make a small release notable). Returns how many are flagged now.
 */
export async function reflagTheaters(db: SyncDb, ids: number[], now = new Date(), country: CountryCode = REFERENCE_COUNTRY): Promise<number> {
  if (!ids.length) return 0;
  const st = await getState(db, country);
  if (!st) return 0;
  const inLists = new Set(st.ids);
  const off =
    country === REFERENCE_COUNTRY
      ? await db.select({ id: movies.tmdbId }).from(movies).where(and(inArray(movies.tmdbId, ids), eq(movies.inTheaters, false)))
      : await db.select({ id: titleCountry.tmdbId }).from(titleCountry).where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.country, country), inArray(titleCountry.tmdbId, ids), eq(titleCountry.inTheaters, false)));
  const todo = off.map((r) => r.id).filter((id) => inLists.has(id));
  return applyFlags(db, todo, new Set(st.nowPlaying), todayIn(country, now), now, country);
}

/**
 * Movies the theaters step looked at recently that aren't flagged (opened inside the window, not adult, runtime fine): they may
 * only be missing IMDb votes, so they are rated like in-theater movies (the ratings queue). Not tied to this run's lists, so a rating
 * that arrives later still finds them.
 */
export function theatersPendingCond(today: string, now = new Date(), cfg = CFG.theaters) {
  return and(
    eq(movies.inTheaters, false),
    eq(movies.adult, false),
    or(isNull(movies.runtime), eq(movies.runtime, 0), gte(movies.runtime, cfg.minRuntime)),
    gte(movies.inTheatersCheckedAt, new Date(now.getTime() - 3 * 86_400_000)),
    gte(movies.usTheatricalDate, addDays(today, -cfg.windowDays)),
    lte(movies.usTheatricalDate, today),
  );
}

/** `theatersPendingCond` for one country's `title_country` row (joined by the caller's EXISTS), with the global movie conditions on `movies`. */
export function theatersPendingCondCountry(today: string, now = new Date(), cfg = CFG.theaters) {
  return and(
    eq(titleCountry.inTheaters, false),
    eq(movies.adult, false),
    or(isNull(movies.runtime), eq(movies.runtime, 0), gte(movies.runtime, cfg.minRuntime)),
    gte(titleCountry.inTheatersCheckedAt, new Date(now.getTime() - 3 * 86_400_000)),
    gte(titleCountry.theatricalDate, addDays(today, -cfg.windowDays)),
    lte(titleCountry.theatricalDate, today),
  )!;
}

/** Clear the flag on movies that were in theaters but are no longer in any candidate list. Returns how many. */
export async function clearDropped(db: SyncDb, ids: number[], country: CountryCode = REFERENCE_COUNTRY): Promise<number> {
  if (country !== REFERENCE_COUNTRY) {
    const gone = await db
      .update(titleCountry)
      .set({ inTheaters: false, inTheatersSince: null, inTheatersCheckedAt: new Date() })
      .where(and(eq(titleCountry.mediaType, "movie"), eq(titleCountry.country, country), eq(titleCountry.inTheaters, true), ids.length ? notInArray(titleCountry.tmdbId, ids) : undefined))
      .returning({ id: titleCountry.tmdbId });
    return gone.length;
  }
  const cleared = await db
    .update(movies)
    .set({ inTheaters: false, inTheatersSince: null, inTheatersCheckedAt: new Date() })
    .where(and(eq(movies.inTheaters, true), ids.length ? notInArray(movies.tmdbId, ids) : undefined))
    .returning({ id: movies.tmdbId });
  return cleared.length;
}

export async function runTheatersSync(
  db: SyncDb,
  sync: (db: SyncDb, id: number) => Promise<void>,
  opts: { deadline: number; now?: Date; collect?: typeof collectCandidates; /** Whose theaters (default: the reference country). */ country?: CountryCode },
): Promise<TheatersSummary> {
  const country = opts.country ?? REFERENCE_COUNTRY;
  const now = opts.now ?? new Date();
  const today = todayIn(country, now);
  let st = await getState(db, country);
  const age = st ? now.getTime() - new Date(st.startedAt).getTime() : Infinity;
  if (!st || (st.done && age > CFG.theaters.recheckGapMs) || (!st.done && age > 2 * 86_400_000)) {
    const c = await (opts.collect ?? collectCandidates)(today, undefined, country);
    const ids = [...new Set([...c.nowPlaying, ...c.discover])];
    st = {
      startedAt: now.toISOString(),
      ids,
      nowPlaying: [...new Set(c.nowPlaying)],
      queue: [...ids],
      done: false,
      stats: { collected: ids.length, synced: 0, failed: 0, flagged: 0, cleared: 0 },
    };
    await setState(db, country, st);
  }
  const summary = (): TheatersSummary => ({ ...st!.stats, remaining: st!.queue.length, done: st!.done });
  if (st.done) return summary();

  const nowPlaying = new Set(st.nowPlaying);
  const fresh = new Date(now.getTime() - CFG.theaters.freshDetailsMs);
  let chunks = 0;
  while (st.queue.length && Date.now() < opts.deadline) {
    const chunk = st.queue.splice(0, CFG.detailsConcurrency);
    // Skip movies the main sync refreshed a moment ago.
    const have = await db.select({ id: movies.tmdbId, at: movies.detailsFetchedAt }).from(movies).where(inArray(movies.tmdbId, chunk));
    const isFresh = new Set(have.filter((h) => h.at && h.at > fresh).map((h) => h.id));
    const results = await Promise.allSettled(chunk.map((id) => (isFresh.has(id) ? Promise.resolve() : sync(db, id))));
    const ok: number[] = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        st!.stats.synced++;
        ok.push(chunk[i]);
      } else {
        st!.stats.failed++;
        console.error(`theaters details failed for ${chunk[i]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
    st.stats.flagged += await applyFlags(db, ok, nowPlaying, today, now, country);
    if (++chunks % 5 === 0) await setState(db, country, st);
  }
  if (st.queue.length === 0) {
    st.stats.cleared = await clearDropped(db, st.ids, country);
    st.done = true;
  }
  await setState(db, country, st);
  return summary();
}
