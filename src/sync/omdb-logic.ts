/** Which seasons the OMDb sync reads next (pure, tested in omdb-logic.test.ts). Rules and budget: PLAN.md → "TV tracking & notifications → Episode ratings". */
import { daysBetween } from "../lib/format";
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
 * The seasons to read, in order: tracked shows before the rest, never-read seasons before refreshes, then the most overdue (oldest read
 * first; ties by show and season so the order is stable). At most `limit`.
 */
export function pickSeasons(cands: SeasonCandidate[], today: string, now: Date, limit: number): SeasonCandidate[] {
  return cands
    .filter((c) => seasonDue(c, today, now))
    .sort(
      (a, b) =>
        Number(b.tracked) - Number(a.tracked) ||
        Number(!!a.fetchedAt) - Number(!!b.fetchedAt) ||
        (a.fetchedAt?.getTime() ?? 0) - (b.fetchedAt?.getTime() ?? 0) ||
        a.showId - b.showId ||
        a.season - b.season,
    )
    .slice(0, Math.max(0, limit));
}
