/** Which seasons the OMDb sync reads next (pure, tested in omdb-logic.test.ts). Rules and budget: PLAN.md → "TV tracking & notifications → Episode ratings". */
import { daysBetween } from "../lib/format";
import type { OmdbEpisode } from "../lib/omdb";
import { isDue } from "../lib/tv-tracking";

/** OMDb's free key allows 1,000 requests a day; the sync stops at this many (UTC day). */
export const OMDB_DAILY_CAP = 800;
/** `sync_state` key of the day's counter ({ date, count }). */
export const OMDB_COUNTER_KEY = "omdb_day";

/** An episode aired within this many days of the season's latest one counts as "currently airing": ratings move daily. */
export const FRESH_DAYS = 14;
/** …and within this many (about 3 months): weekly. */
export const RECENT_DAYS = 92;

/**
 * How often a season's ratings are re-read, from how long ago its latest aired episode aired: 14 days or less → daily, up to ~3 months →
 * weekly, older → every 90 days. null = nothing has aired (no episode dated on or before today): never read.
 */
export function ratingsIntervalDays(latestAired: string | null, today: string): number | null {
  if (!latestAired || latestAired > today) return null;
  const age = daysBetween(latestAired, today);
  return age <= FRESH_DAYS ? 1 : age <= RECENT_DAYS ? 7 : 90;
}

/** A season OMDb answered HTTP 200 "no" for ("Error getting data."): try again about this many days later, whatever its usual cadence. */
export const REJECTED_RETRY_DAYS = 1;
/** A season whose OMDb entries matched none of TMDB's episodes (wrong IMDb id, different cut): read again after this many days. */
export const NO_MATCH_RETRY_DAYS = 30;

/**
 * The `ratings_fetched_at` to store so the season is next due about `waitDays` from `now`, whatever its usual interval (`seasonDue` reads a
 * season again `every` days after the stamp): `now` for the usual interval, earlier when it is longer than the wait, LATER (a future stamp) when shorter.
 */
export function stampForRetry(now: Date, every: number | null, waitDays: number): Date {
  return new Date(now.getTime() + (waitDays - (every ?? waitDays)) * 86_400_000);
}

export interface SeasonCandidate {
  showId: number;
  imdbId: string;
  season: number;
  /** A shelf, episode watch, season rating or notification choice: someone follows the show. */
  tracked: boolean;
  /** Latest episode date on or before today ("YYYY-MM-DD"), null when nothing has aired. */
  latestAired: string | null;
  /** When the season's ratings were last read (null = never). */
  fetchedAt: Date | null;
}

/** Is this season due a read right now? Season 0 (specials) and seasons with nothing aired never are. */
export function seasonDue(c: SeasonCandidate, today: string, now: Date): boolean {
  if (c.season < 1) return false;
  const every = ratingsIntervalDays(c.latestAired, today);
  return every !== null && isDue(c.fetchedAt, every, now);
}

/**
 * The seasons to read, in order: tracked shows before the rest, then seasons due DAILY (airing now: their ratings move) before the weekly and
 * 90-day ones, never-read seasons before refreshes, then the most overdue (oldest read first; ties by show and season so the order is
 * stable). At most `limit`.
 */
export function pickSeasons(cands: SeasonCandidate[], today: string, now: Date, limit: number): SeasonCandidate[] {
  return cands
    .filter((c) => seasonDue(c, today, now))
    .sort(
      (a, b) =>
        Number(b.tracked) - Number(a.tracked) ||
        Number(ratingsIntervalDays(a.latestAired, today) !== 1) - Number(ratingsIntervalDays(b.latestAired, today) !== 1) ||
        Number(!!a.fetchedAt) - Number(!!b.fetchedAt) ||
        (a.fetchedAt?.getTime() ?? 0) - (b.fetchedAt?.getTime() ?? 0) ||
        a.showId - b.showId ||
        a.season - b.season,
    )
    .slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Matching OMDb's episodes to TMDB's by evidence (dates, titles), not by number alone. IMDb and TMDB number episodes differently (combined
// cartoon entries, specials, double episodes, Netflix drops); a wrong match puts a rating on the wrong episode, so an uncertain one is skipped.

export interface TmdbEpisodeLite {
  episode: number;
  name: string | null;
  /** "YYYY-MM-DD" or null. */
  airDate: string | null;
}
export interface EpisodeMatch {
  /** TMDB's episode number. */
  tmdb: number;
  omdb: OmdbEpisode;
  /** Which pass found it: 1 same date, 2 within a day, 3 same title, 4 same number. */
  pass: 1 | 2 | 3 | 4;
}

/** Title for comparison: NFKD, accents and punctuation gone, lower case, no leading the / a / an, one space between words. "Part 1" and "(1)" keep their digits. */
export function normalizeTitle(t: string | null | undefined): string {
  if (!t) return "";
  return t
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

/** "Episode 3", "Episode #1.1": a placeholder, no evidence about which episode it is. */
const isPlaceholder = (t: string | null) => !t || /^(episode|ep)\.?\s*#?\s*\d+([.:]\d+)?$/i.test(t.trim());

const near = (a: string, b: string) => Math.abs(daysBetween(a, b)) <= 1;

/** Groups the indexes by a key (entries with a null key are left out). */
function groupBy<T>(items: T[], key: (t: T) => string | null): Map<string, number[]> {
  const m = new Map<string, number[]>();
  items.forEach((t, i) => {
    const k = key(t);
    if (k !== null) m.set(k, [...(m.get(k) ?? []), i]);
  });
  return m;
}

/**
 * Which of OMDb's episodes of a season are which of TMDB's. One-to-one only: a candidate counts only when it is unique on BOTH sides;
 * IMDb entries that fit several TMDB episodes (a combined "A/B/C" cartoon entry, a merged two-parter) are skipped, and so is an entry whose title
 * joins segments with "/" while TMDB's is a single one: no rating beats a shared or wrong one. Passes, each only for what is still unmatched:
 *  1. the same air date, when that date belongs to one episode on each side;
 *  2. within a day (time zones), when the episode has exactly one candidate (and the candidate exactly one);
 *  3. the same normalized title (placeholders like "Episode #1.1" don't count);
 *  4. the same number, only when both sides have the same number of aired episodes, no pair from 1–3 has differing numbers, and the pair's
 *     dates are within a day or one is missing (a Netflix drop of the whole season on one day, IMDb placeholder titles).
 * `today` ("YYYY-MM-DD", US) decides what has aired. Pure.
 */
export function matchSeason(tmdb: TmdbEpisodeLite[], omdb: OmdbEpisode[], today: string): EpisodeMatch[] {
  const pairs: EpisodeMatch[] = [];
  const usedT = new Set<number>();
  const usedO = new Set<number>();
  /** Segmented IMDb title vs a single TMDB segment: not the same thing (unless the titles are literally the same). */
  const segmentMismatch = (t: TmdbEpisodeLite, o: OmdbEpisode) => !!o.title && o.title.includes("/") && !(t.name ?? "").includes("/") && normalizeTitle(o.title) !== normalizeTitle(t.name);
  const take = (ti: number, oi: number, pass: EpisodeMatch["pass"]) => {
    if (segmentMismatch(tmdb[ti], omdb[oi])) return;
    usedT.add(ti);
    usedO.add(oi);
    pairs.push({ tmdb: tmdb[ti].episode, omdb: omdb[oi], pass });
  };
  const freeT = () => tmdb.map((_, i) => i).filter((i) => !usedT.has(i));
  const freeO = () => omdb.map((_, i) => i).filter((i) => !usedO.has(i));

  // 1. Exactly the same date, one episode each side.
  {
    const gt = groupBy(tmdb, (t) => t.airDate);
    const go = groupBy(omdb, (o) => o.released);
    for (const [date, ts] of gt) {
      const os = go.get(date);
      if (ts.length === 1 && os?.length === 1) take(ts[0], os[0], 1);
    }
  }

  // 2. Within a day, for still-unmatched episodes with exactly one candidate (and the candidate with exactly one).
  {
    const ft = freeT().filter((i) => tmdb[i].airDate);
    const fo = freeO().filter((i) => omdb[i].released);
    const cand = new Map<number, number[]>(ft.map((ti) => [ti, fo.filter((oi) => near(tmdb[ti].airDate!, omdb[oi].released!))]));
    const back = new Map<number, number[]>(fo.map((oi) => [oi, ft.filter((ti) => near(tmdb[ti].airDate!, omdb[oi].released!))]));
    for (const [ti, os] of cand) if (os.length === 1 && back.get(os[0])!.length === 1) take(ti, os[0], 2);
  }

  // 3. Same normalized title, unique on both sides.
  {
    const gt = groupBy(freeT().map((i) => tmdb[i]), (t) => (isPlaceholder(t.name) ? null : normalizeTitle(t.name) || null));
    const fo = freeO();
    const go = groupBy(fo.map((i) => omdb[i]), (o) => (isPlaceholder(o.title) ? null : normalizeTitle(o.title) || null));
    const ft = freeT();
    for (const [title, ts] of gt) {
      const os = go.get(title);
      if (ts.length === 1 && os?.length === 1) take(ft[ts[0]], fo[os[0]], 3);
    }
  }

  // 4. Same number: only when everything agrees the numbering is the same.
  {
    const airedT = tmdb.filter((t) => t.airDate && t.airDate <= today).length;
    const airedO = omdb.filter((o) => !o.released || o.released <= today).length; // an entry without a date counts: its date can't contradict TMDB's
    const sameNumbering = airedT > 0 && airedT === airedO && pairs.every((p) => p.omdb.episode === p.tmdb);
    if (sameNumbering) {
      const go = groupBy(omdb, (o) => (o.episode === null ? null : String(o.episode)));
      for (const ti of freeT()) {
        const os = go.get(String(tmdb[ti].episode));
        if (os?.length !== 1 || usedO.has(os[0])) continue;
        const oi = os[0];
        const a = tmdb[ti].airDate;
        const b = omdb[oi].released;
        if (a && b && !near(a, b)) continue;
        take(ti, oi, 4);
      }
    }
  }
  return pairs.sort((a, b) => a.tmdb - b.tmdb);
}
