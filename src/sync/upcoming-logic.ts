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
 *  - MDBList's digital date (`mdblistDigitalDate`) is a real announced date too: it is used when TMDB has no usable US digital
 *    date for the movie (always plain "Digital", no service).
 *  - Release day: a date that is today or in the past stays announced for `arrivalGraceDays` while the movie hasn't arrived
 *    (At home: not on a service yet, see below; theatrical: the page hides it once the movie is flagged in theaters).
 *  - Notable: unreleased movies have no votes, so popularity decides (a US certification or a service premiere lowers the bar);
 *    IMDb votes at the newest era's bar (SYNC_CONFIG.eras, 2025+) count like TMDB votes do for a listed movie.
 */
import { REFERENCE_COUNTRY, tmdbRegion, type CountryCode } from "../lib/countries";
import type { TmdbReleaseDatesCountry } from "../lib/tmdb";
import { SYNC_CONFIG } from "./config";
import { newReleaseImdbVotes } from "./logic";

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
  ["crave", /\bcrave\b/],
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

/** Every release entry of one country (default: the US) from TMDB's release_dates (date as "YYYY-MM-DD"), plus whether any carries a certification. */
export function extractReleases(results: TmdbReleaseDatesCountry[] | undefined, country: CountryCode = REFERENCE_COUNTRY): { releases: UsRelease[]; hasCertification: boolean } {
  const us = results?.find((r) => r.iso_3166_1 === tmdbRegion(country))?.release_dates ?? [];
  return {
    releases: us.filter((r) => r.release_date).map((r) => ({ type: r.type, date: r.release_date.slice(0, 10), note: r.note ?? "" })),
    hasCertification: us.some((r) => !!r.certification),
  };
}

/** The US entries (the reference country's). */
export const extractUsReleases = (results: TmdbReleaseDatesCountry[] | undefined) => extractReleases(results, REFERENCE_COUNTRY);

export interface UpcomingInput {
  adult: boolean;
  runtime: number | null;
  posterPath: string | null;
  popularity: number | null;
  voteCount: number | null;
  /** MDBList's IMDb vote count (null / absent until the movie has been rated). */
  imdbVotes?: number | null;
  /** MDBList's digital release date, when it has one. */
  mdblistDigitalDate?: string | null;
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
export function isNotable(i: Pick<UpcomingInput, "adult" | "runtime" | "posterPath" | "popularity" | "voteCount" | "hasCertification" | "imdbVotes">, signal = false, cfg: UpcomingConfig = SYNC_CONFIG.upcoming): boolean {
  if (i.adult || !i.posterPath) return false;
  if (i.runtime && i.runtime > 0 && i.runtime < cfg.minRuntime) return false;
  const pop = i.popularity ?? 0;
  return pop >= cfg.minPopularity || (i.voteCount ?? 0) >= cfg.minTmdbVotes || (i.imdbVotes ?? 0) >= newReleaseImdbVotes() || ((i.hasCertification || signal) && pop >= cfg.minPopularityWithSignal);
}

/**
 * The upcoming dates to store for a movie (all null when there's nothing to list). `today` = the US date. A date is announced while
 * it is ahead, and on its day and for `arrivalGraceDays` after it while the movie hasn't arrived (At home: a movie that is on a
 * service stops counting at once; theatrical: the queries hide it as soon as the movie is flagged in theaters).
 */
export function upcomingFields(i: UpcomingInput, today: string, cfg: UpcomingConfig = SYNC_CONFIG.upcoming, cutoff: string = SYNC_CONFIG.releaseCutoff): UpcomingFields {
  const first = [i.usTheatricalDate, i.usDigitalDate, i.usPhysicalDate].filter((d): d is string => !!d).sort()[0];
  if (first && first < cutoff) return NO_UPCOMING; // an old movie's re-release / new streaming deal
  const theatricalEnd = shiftDay(today, cfg.theatricalWindowDays);
  const homeEnd = shiftDay(today, cfg.homeWindowDays);
  const graceStart = shiftDay(today, -cfg.arrivalGraceDays);

  // Theatrical: its first US theatrical / limited date is ahead, or within the grace period (a movie flagged in theaters is "Now").
  const theatrical = i.usTheatricalDate && i.usTheatricalDate >= graceStart && i.usTheatricalDate <= theatricalEnd ? i.usTheatricalDate : null;

  // At home: announced future digital dates we can read.
  const entries = i.releases
    .filter((r) => r.type === 4 && r.date >= graceStart && r.date <= homeEnd)
    .filter((r) => !i.usTheatricalDate || r.date >= i.usTheatricalDate) // a home date before the theatrical one is bad data
    .flatMap((r) => {
      const note = r.note.trim();
      const service = serviceFromNote(note);
      if (note && !service) return []; // a note we can't read: not a dependable date
      if (i.isAvailable && (!service || i.onServices.includes(service))) return []; // already at home: only a new streaming premiere counts
      return [{ date: r.date, service }];
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (b.service ? 1 : 0) - (a.service ? 1 : 0)));
  let home: { date: string; service: string | null } | null = entries[0] ?? null;

  // MDBList's digital date: a real announced date, used only when TMDB has no usable US digital date (none ahead / in the grace
  // period, and none already past) and the movie isn't on any service yet. Always plain digital (no service named).
  const md = i.mdblistDigitalDate;
  if (
    !home && md && !i.isAvailable && md >= graceStart && md <= homeEnd &&
    !i.releases.some((r) => r.type === 4 && r.date <= today) &&
    (!i.usTheatricalDate || md >= i.usTheatricalDate)
  ) {
    home = { date: md, service: null };
  }

  const base = { adult: i.adult, runtime: i.runtime, posterPath: i.posterPath, popularity: i.popularity, voteCount: i.voteCount, imdbVotes: i.imdbVotes ?? null, hasCertification: i.hasCertification };
  return {
    theatricalDate: theatrical && isNotable(base, false, cfg) ? theatrical : null,
    homeDate: home && isNotable(base, !!home.service, cfg) ? home.date : null,
    homeService: home && isNotable(base, !!home.service, cfg) ? home.service : null,
  };
}
