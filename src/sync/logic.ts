/** Pure sync logic (no I/O) so it can be unit-tested with fixtures. */
import type { AvailabilityType } from "../db/schema";
import type { TmdbMovieDetails, TmdbProvider, TmdbReleaseDatesCountry } from "../lib/tmdb";
import { SYNC_CONFIG } from "./config";

export interface UsReleaseDates {
  usTheatricalDate: string | null;
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
}

const day = (iso: string) => iso.slice(0, 10);
const minDate = (dates: (string | null | undefined)[]): string | null => {
  const xs = dates.filter((d): d is string => !!d);
  return xs.length ? xs.reduce((a, b) => (a < b ? a : b)) : null;
};

/** Only US dates count (festival premieres elsewhere are ignored). */
export function extractUsReleaseDates(results: TmdbReleaseDatesCountry[] | undefined): UsReleaseDates {
  const us = results?.find((r) => r.iso_3166_1 === "US")?.release_dates ?? [];
  const ofTypes = (...types: number[]) =>
    minDate(us.filter((r) => types.includes(r.type) && r.release_date).map((r) => day(r.release_date)));
  return { usTheatricalDate: ofTypes(2, 3), usDigitalDate: ofTypes(4), usPhysicalDate: ofTypes(5) };
}

/** Least of digital, physical and the day we first saw it available. */
export function homeReleaseDate(d: {
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
  firstSeenAvailable: string | null;
}): string | null {
  return minDate([d.usDigitalDate, d.usPhysicalDate, d.firstSeenAvailable]);
}

export function sortTitle(title: string): string {
  const t = title.trim().toLowerCase();
  const stripped = t.replace(/^(the|a|an)\s+/, "");
  return stripped.length > 0 ? stripped : t;
}

export interface AvailabilityRow {
  providerId: number;
  type: AvailabilityType;
}

const TYPES: AvailabilityType[] = ["flatrate", "free", "ads", "rent", "buy"];

/** Flatten TMDB's US watch/providers into unique (provider, type) rows plus provider info. */
export function extractAvailability(movie: Pick<TmdbMovieDetails, "watch/providers">): {
  rows: AvailabilityRow[];
  providers: TmdbProvider[];
} {
  const us = movie["watch/providers"]?.results?.US;
  const rows: AvailabilityRow[] = [];
  const providers = new Map<number, TmdbProvider>();
  const seen = new Set<string>();
  for (const type of TYPES) {
    for (const p of us?.[type] ?? []) {
      const k = `${p.provider_id}:${type}`;
      if (seen.has(k)) continue;
      seen.add(k);
      rows.push({ providerId: p.provider_id, type });
      providers.set(p.provider_id, p);
    }
  }
  return { rows, providers: [...providers.values()] };
}

export interface ListingInput {
  adult: boolean;
  runtime: number | null;
  isAvailable: boolean;
  usTheatricalDate: string | null;
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
  tmdbVoteCount: number | null;
  imdbVotes: number | null;
}

/** Everything in the junk filter except the vote counts (decides whether ratings are worth fetching). */
export function passesBaseFilter(m: Omit<ListingInput, "tmdbVoteCount" | "imdbVotes">, cfg = SYNC_CONFIG): boolean {
  const { junk, releaseCutoff } = cfg;
  // "New" = the movie's FIRST US release (theatrical, digital or physical) is on/after the cutoff.
  // An old film with a new Blu-ray or a new streaming debut doesn't count.
  const firstUs = [m.usTheatricalDate, m.usDigitalDate, m.usPhysicalDate].filter((d): d is string => !!d).sort()[0];
  const hasNewRelease = !!firstUs && firstUs >= releaseCutoff;
  if (!hasNewRelease || !m.isAvailable || m.adult) return false;
  if (m.runtime === null || m.runtime === 0) return junk.allowUnknownRuntime;
  return m.runtime >= junk.minRuntime;
}

export function isListed(m: ListingInput, cfg = SYNC_CONFIG): boolean {
  if (!passesBaseFilter(m, cfg)) return false;
  return (m.tmdbVoteCount ?? 0) >= cfg.junk.minTmdbVotes || (m.imdbVotes ?? 0) >= cfg.junk.minImdbVotes;
}

/** Days until the next ratings refresh, by how long ago the home release was. */
export function refreshIntervalDays(home: string | null, now: Date, cfg = SYNC_CONFIG): number {
  if (!home) return 7;
  const ageDays = Math.floor((now.getTime() - new Date(home + "T00:00:00Z").getTime()) / 86_400_000);
  for (const tier of cfg.refresh) if (ageDays < tier.maxAgeDays) return tier.everyDays;
  return cfg.refreshDefaultDays;
}

export function nextRefreshAt(home: string | null, now: Date, cfg = SYNC_CONFIG): Date {
  return new Date(now.getTime() + refreshIntervalDays(home, now, cfg) * 86_400_000);
}
