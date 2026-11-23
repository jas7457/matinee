/**
 * "Coming soon", the pure part (no I/O, unit-tested): which US release dates count as announced, which service a streaming
 * premiere is on, and whether an unreleased movie is notable enough to list.
 *
 * Rules (PLAN.md, "Coming soon"):
 *  - Only dates TMDB lists for the US. Nothing is ever guessed or derived (our fallback home date, `homeReleaseDate`, is NOT used).
 *  - Theatrical: the movie's first US theatrical / limited date (types 2, 3) is still ahead. When it opens it moves to "Now".
 *  - At home: an announced US digital date (type 4) that is still ahead. TMDB's release note names the service for streaming
 *    premieres ("Netflix"); an empty note is plain digital (rent / buy). A note we can't read as a known service (festival names,
 *    "estimate", "Subtitled Version", a YouTube channel…) makes that entry unreliable, so it is ignored.
 *  - A movie already at home only counts for a streaming premiere on a service it isn't on yet; the first-release cutoff
 *    (SYNC_CONFIG.releaseCutoff) applies, so what shows here later shows in "Now" too.
 *  - Notable: unreleased movies have no votes, so popularity decides (a US certification or a service premiere lowers the bar).
 */
import type { TmdbReleaseDatesCountry } from "../lib/tmdb";
import { SYNC_CONFIG } from "./config";

export type UpcomingConfig = typeof SYNC_CONFIG.upcoming;

/** Services a release note can name (subscription / free ones; stores like "Apple TV Store" are rent / buy). */
const NOTE_SERVICES: [key: string, re: RegExp][] = [
  ["netflix", /\bnetflix\b/],
  ["prime-video", /\b(?:amazon\s+)?prime\s+video\b|\bamazon\s+prime\b/],
  ["apple-tv", /\bapple\s+tv(?:\s*\+|\s+plus)?(?!\s+store)/],
  ["disney-plus", /\bdisney\s*(?:\+|plus)/],
  ["hbo-max", /\bhbo\s+max\b|\bmax\b|\bhbo\b/],
  ["hulu", /\bhulu\b/],
  ["paramount-plus", /\bparamount\s*(?:\+|plus)/],
  ["peacock", /\bpeacock\b/],
  ["starz", /\bstarz\b/],
  ["mgm-plus", /\bmgm\s*(?:\+|plus)/],
  ["amc-plus", /\bamc\s*(?:\+|plus)/],
  ["shudder", /\bshudder\b/],
  ["mubi", /\bmubi\b/],
  ["criterion-channel", /\bcriterion\s+channel\b/],
  ["tubi", /\btubi\b/],
  ["pluto-tv", /\bpluto\s+tv\b/],
  ["roku-channel", /\broku\s+channel\b/],
];

/** Our service key for a TMDB release note, or null (empty, or not a service we know). Several services: the first named. */
export function serviceFromNote(note: string | null | undefined): string | null {
  const t = (note ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!t || t.length > 80) return null;
  let best: { key: string; at: number } | null = null;
  for (const [key, re] of NOTE_SERVICES) {
    const at = t.search(re);
    if (at >= 0 && (!best || at < best.at)) best = { key, at };
  }
  return best?.key ?? null;
}

export interface UsRelease {
  type: number;
  /** "YYYY-MM-DD" */
  date: string;
  note: string;
}

/** Every US release entry from TMDB's release_dates (date as "YYYY-MM-DD"), plus whether any carries a certification. */
export function extractUsReleases(results: TmdbReleaseDatesCountry[] | undefined): { releases: UsRelease[]; hasCertification: boolean } {
  const us = results?.find((r) => r.iso_3166_1 === "US")?.release_dates ?? [];
  return {
    releases: us.filter((r) => r.release_date).map((r) => ({ type: r.type, date: r.release_date.slice(0, 10), note: r.note ?? "" })),
    hasCertification: us.some((r) => !!r.certification),
  };
}

export interface UpcomingInput {
  adult: boolean;
  runtime: number | null;
  posterPath: string | null;
  popularity: number | null;
  voteCount: number | null;
  /** TMDB lists a US certification for it (rating board has seen it: a sign it's a real release). */
  hasCertification: boolean;
  usTheatricalDate: string | null;
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
  /** Every US release entry (all types). */
  releases: UsRelease[];
  isAvailable: boolean;
  /** Service keys it's on right now (subscription / free). */
  onServices: string[];
}

export interface UpcomingFields {
  theatricalDate: string | null;
  homeDate: string | null;
  homeService: string | null;
}
export const NO_UPCOMING: UpcomingFields = { theatricalDate: null, homeDate: null, homeService: null };

const dayNumber = (d: string) => Date.parse(d + "T00:00:00Z") / 86_400_000;
export const shiftDay = (d: string, n: number) => new Date((dayNumber(d) + n) * 86_400_000).toISOString().slice(0, 10);

/** Enough interest to list an unreleased movie (see the file comment). `signal`: another sign it's real (a streaming premiere on a known service). */
export function isNotable(i: Pick<UpcomingInput, "adult" | "runtime" | "posterPath" | "popularity" | "voteCount" | "hasCertification">, signal = false, cfg: UpcomingConfig = SYNC_CONFIG.upcoming): boolean {
  if (i.adult || !i.posterPath) return false;
  if (i.runtime && i.runtime > 0 && i.runtime < cfg.minRuntime) return false;
  const pop = i.popularity ?? 0;
  return pop >= cfg.minPopularity || (i.voteCount ?? 0) >= cfg.minTmdbVotes || ((i.hasCertification || signal) && pop >= cfg.minPopularityWithSignal);
}

/**
 * The upcoming dates to store for a movie (all null when there's nothing to list). `today` = the US date. Dates must be strictly
 * after today: a date that arrives drops out the same day (the movie is then "Now" or simply released).
 */
export function upcomingFields(i: UpcomingInput, today: string, cfg: UpcomingConfig = SYNC_CONFIG.upcoming, cutoff: string = SYNC_CONFIG.releaseCutoff): UpcomingFields {
  const first = [i.usTheatricalDate, i.usDigitalDate, i.usPhysicalDate].filter((d): d is string => !!d).sort()[0];
  if (first && first < cutoff) return NO_UPCOMING; // an old movie's re-release / new streaming deal
  const theatricalEnd = shiftDay(today, cfg.theatricalWindowDays);
  const homeEnd = shiftDay(today, cfg.homeWindowDays);

  // Theatrical: its first US theatrical / limited date is ahead (an earlier one means it has opened: that's "Now").
  const theatrical = i.usTheatricalDate && i.usTheatricalDate > today && i.usTheatricalDate <= theatricalEnd ? i.usTheatricalDate : null;

  // At home: announced future digital dates we can read.
  const entries = i.releases
    .filter((r) => r.type === 4 && r.date > today && r.date <= homeEnd)
    .filter((r) => !i.usTheatricalDate || r.date >= i.usTheatricalDate) // a home date before the theatrical one is bad data
    .flatMap((r) => {
      const note = r.note.trim();
      const service = serviceFromNote(note);
      if (note && !service) return []; // a note we can't read: not a dependable date
      if (i.isAvailable && (!service || i.onServices.includes(service))) return []; // already at home: only a new streaming premiere counts
      return [{ date: r.date, service }];
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (b.service ? 1 : 0) - (a.service ? 1 : 0)));
  const home = entries[0] ?? null;

  const base = { adult: i.adult, runtime: i.runtime, posterPath: i.posterPath, popularity: i.popularity, voteCount: i.voteCount, hasCertification: i.hasCertification };
  return {
    theatricalDate: theatrical && isNotable(base, false, cfg) ? theatrical : null,
    homeDate: home && isNotable(base, !!home.service, cfg) ? home.date : null,
    homeService: home && isNotable(base, !!home.service, cfg) ? home.service : null,
  };
}
