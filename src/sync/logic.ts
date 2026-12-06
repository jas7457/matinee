/** Pure sync logic (no I/O) so it can be unit-tested with fixtures. */
import type { AvailabilityType } from "../db/schema";
import { REFERENCE_COUNTRY, tmdbRegion, type CountryCode } from "../lib/countries";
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

/** Only one country's dates count (festival premieres elsewhere are ignored). The field names say "us" for historical reasons: they hold that country's dates. */
export function extractReleaseDates(results: TmdbReleaseDatesCountry[] | undefined, country: CountryCode = REFERENCE_COUNTRY): UsReleaseDates {
  const us = results?.find((r) => r.iso_3166_1 === tmdbRegion(country))?.release_dates ?? [];
  const ofTypes = (...types: number[]) =>
    minDate(us.filter((r) => types.includes(r.type) && r.release_date).map((r) => day(r.release_date)));
  return { usTheatricalDate: ofTypes(2, 3), usDigitalDate: ofTypes(4), usPhysicalDate: ofTypes(5) };
}

export interface HomeDateInput {
  usTheatricalDate: string | null;
  usDigitalDate: string | null;
  usPhysicalDate: string | null;
  mdblistDigitalDate?: string | null;
  firstSeenAvailable: string | null;
  /** Day the sync first ran. A firstSeen on that day only means "already available", not a release date. */
  trackingStarted?: string | null;
}

/** The earliest US release of any type (theatrical, digital, physical), or null. */
export function firstUsRelease(d: Pick<UsReleaseDates, "usTheatricalDate" | "usDigitalDate" | "usPhysicalDate">): string | null {
  return minDate([d.usTheatricalDate, d.usDigitalDate, d.usPhysicalDate]);
}

const dayNumber = (d: string) => Date.parse(d + "T00:00:00Z") / 86_400_000;

/**
 * First day the movie was watchable at home:
 * 1. earliest of the known home dates: digital (TMDB, else MDBList), physical,
 *    and the day we first saw it on a service (only if that was after tracking started);
 * 2. otherwise its US theatrical date (best guess for movies already at home when tracking began);
 * never before the theatrical date, and finally capped at firstSeenAvailable (we saw it at home then).
 */
export function homeReleaseDate(d: HomeDateInput, cfg = SYNC_CONFIG): string | null {
  // "First seen on a service" is only a release date for a movie we met soon after it came out. A backfilled older film that we saw
  // for the first time long after its release (or an old film that just joined a service) was at home long before: it is not "new".
  const firstUs = firstUsRelease(d);
  const soonAfterRelease = !firstUs || !d.firstSeenAvailable || dayNumber(d.firstSeenAvailable) - dayNumber(firstUs) <= cfg.firstSeenTrustDays;
  const trustedFirstSeen =
    d.firstSeenAvailable && d.trackingStarted && d.firstSeenAvailable > d.trackingStarted && soonAfterRelease ? d.firstSeenAvailable : null;
  // A home date years after the first US release is a later streaming arrival of an old film, not its release at home.
  const lastPlausible = firstUs ? new Date((dayNumber(firstUs) + cfg.homeDateMaxGapDays) * 86_400_000).toISOString().slice(0, 10) : null;
  const plausible = (x: string | null | undefined) => (x && (!lastPlausible || x <= lastPlausible) ? x : null);
  // Same for a theatrical date years after an earlier digital / physical release: a re-release (Sholay: DVD 2002, theaters again 2025).
  const theatrical = plausible(d.usTheatricalDate);
  let home =
    minDate([plausible(d.usDigitalDate) ?? plausible(d.mdblistDigitalDate), plausible(d.usPhysicalDate), trustedFirstSeen]) ??
    theatrical ??
    d.firstSeenAvailable;
  if (home && theatrical && home < theatrical) home = theatrical;
  // Last: we saw it at home on firstSeenAvailable, so it can't be later than that.
  if (home && d.firstSeenAvailable && d.firstSeenAvailable < home) home = d.firstSeenAvailable;
  return home;
}

/**
 * JustWatch lists pre-orders for movies still in theaters (e.g. buy-only on Fandango days after opening).
 * Treat "buy only, no digital date, theatrical release in the last N days" as not available yet.
 */
export function looksLikePreorder(
  d: { usTheatricalDate: string | null; usDigitalDate: string | null; types: string[] },
  today: string,
  cfg = SYNC_CONFIG,
): boolean {
  if (d.usDigitalDate || !d.usTheatricalDate || d.types.length === 0) return false;
  if (!d.types.every((t) => t === "buy")) return false;
  const days = (Date.parse(today + "T00:00:00Z") - Date.parse(d.usTheatricalDate + "T00:00:00Z")) / 86_400_000;
  // Negative = offered before opening day: also a pre-order.
  return days < cfg.preorderWindowDays;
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

/** The US dates (the reference country's). */
export const extractUsReleaseDates = (results: TmdbReleaseDatesCountry[] | undefined): UsReleaseDates => extractReleaseDates(results, REFERENCE_COUNTRY);

/** A movie's certification in a country ("R", "14A"): the first non-empty one TMDB lists, or null. */
export function extractCertification(results: TmdbReleaseDatesCountry[] | undefined, country: CountryCode = REFERENCE_COUNTRY): string | null {
  const entries = results?.find((r) => r.iso_3166_1 === tmdbRegion(country))?.release_dates ?? [];
  return entries.map((r) => r.certification?.trim()).find((c) => !!c) || null;
}

/** Flatten TMDB's watch/providers of one country into unique (provider, type) rows plus provider info. */
export function extractAvailability(movie: Pick<TmdbMovieDetails, "watch/providers">, country: CountryCode = REFERENCE_COUNTRY): {
  rows: AvailabilityRow[];
  providers: TmdbProvider[];
} {
  const us = movie["watch/providers"]?.results?.[tmdbRegion(country)];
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

/** The era (notability bar, refresh rate) of a movie by the year of its earliest US release; null = older than the catalog floor / unknown. */
export function eraFor(firstUs: string | null, cfg = SYNC_CONFIG): (typeof SYNC_CONFIG.eras)[number] | null {
  if (!firstUs) return null;
  const year = Number(firstUs.slice(0, 4));
  return [...cfg.eras].sort((a, b) => b.fromYear - a.fromYear).find((e) => year >= e.fromYear) ?? null;
}

/** Everything in the junk filter except the vote counts (decides whether ratings are worth fetching). */
export function passesBaseFilter(m: Omit<ListingInput, "tmdbVoteCount" | "imdbVotes">, cfg = SYNC_CONFIG): boolean {
  const { junk, listFrom } = cfg;
  // The movie's FIRST US release (theatrical, digital or physical) must be inside the catalog (on/after `listFrom`).
  // An old film with a new Blu-ray or a new streaming debut keeps its old date, so it counts as old.
  const firstUs = firstUsRelease(m);
  const inCatalog = !!firstUs && firstUs >= listFrom;
  if (!inCatalog || !m.isAvailable || m.adult) return false;
  if (m.runtime === null || m.runtime === 0) return junk.allowUnknownRuntime;
  return m.runtime >= junk.minRuntime;
}

/** Notable enough for its era: TMDB votes or IMDb votes at least the era's bar (older eras need more). */
export function isNotable(m: Pick<ListingInput, "usTheatricalDate" | "usDigitalDate" | "usPhysicalDate" | "tmdbVoteCount" | "imdbVotes">, cfg = SYNC_CONFIG): boolean {
  const era = eraFor(firstUsRelease(m), cfg);
  if (!era) return false;
  return (m.tmdbVoteCount ?? 0) >= era.minTmdbVotes || (m.imdbVotes ?? 0) >= era.minImdbVotes;
}

/** The IMDb-votes bar of the newest release era (2025+): the alternative to TMDB votes that In theaters and Coming soon share with At Home. */
export function newReleaseImdbVotes(cfg = SYNC_CONFIG): number {
  return (eraFor(cfg.releaseCutoff, cfg) ?? cfg.eras[0]).minImdbVotes;
}

export function isListed(m: ListingInput, cfg = SYNC_CONFIG): boolean {
  return passesBaseFilter(m, cfg) && isNotable(m, cfg);
}

/** How often (days) a movie's TMDB details / availability are re-checked by the main sync, by era (newest releases daily). */
export function detailsEveryDays(firstUs: string | null, cfg = SYNC_CONFIG): number {
  return eraFor(firstUs, cfg)?.detailsEveryDays ?? cfg.eras[cfg.eras.length - 1].detailsEveryDays;
}

/** Days until the next ratings refresh, by how long ago the home release was. */
export function refreshIntervalDays(home: string | null, now: Date, cfg = SYNC_CONFIG): number {
  if (!home) return 7;
  const ageDays = Math.floor((now.getTime() - new Date(home + "T00:00:00Z").getTime()) / 86_400_000);
  for (const tier of cfg.refresh) if (ageDays < tier.maxAgeDays) return tier.everyDays;
  return cfg.refreshDefaultDays;
}

/**
 * A LISTED title with a blank Tomatometer that came out recently or has critics' Metacritic reviews is retried sooner (MDBList lag),
 * backing off with every blank answer in a row (`rtBlankRetry.backoffDays`: 14, 28, 56 days, then null = the normal tier).
 */
export function rtBlankRetryDays(
  r: { rtCritic: number | null; metacriticCount: number | null; listed: boolean; rtBlankRuns: number },
  newestDate: string | null,
  now: Date,
  cfg = SYNC_CONFIG,
): number | null {
  if (r.rtCritic !== null || !r.listed) return null;
  const t = cfg.rtBlankRetry;
  const ageDays = newestDate ? Math.floor((now.getTime() - new Date(newestDate.slice(0, 10) + "T00:00:00Z").getTime()) / 86_400_000) : null;
  const recent = ageDays !== null && ageDays >= 0 && ageDays <= t.recentDays;
  if (!recent && (r.metacriticCount ?? 0) < t.minMetacriticCount) return null;
  return t.backoffDays[Math.max(1, r.rtBlankRuns) - 1] ?? null;
}

/**
 * `inTheaters`: movies playing in theaters refresh at least every `theaters.ratingsEveryDays` days (RT moves fast in release weeks).
 * `upcoming` (an announced date still ahead): every `upcoming.ratingsEveryDays` days, whatever the (future or missing) home date
 * says; a movie that is already out keeps its faster age tier.
 */
export function nextRefreshAt(
  home: string | null,
  now: Date,
  cfg = SYNC_CONFIG,
  inTheaters = false,
  upcoming = false,
  /** The ratings as stored after this fetch: a blank Tomatometer on a listed, recent / reviewed movie gets the short retry (`rtBlankRetry`). */
  stored?: { rtCritic: number | null; metacriticCount: number | null; listed: boolean; rtBlankRuns: number },
): Date {
  let days = refreshIntervalDays(home, now, cfg);
  const retry = stored ? rtBlankRetryDays(stored, home, now, cfg) : null;
  if (retry !== null) days = Math.min(days, retry);
  if (upcoming) {
    const out = !!home && home <= now.toISOString().slice(0, 10);
    days = out ? Math.min(days, cfg.upcoming.ratingsEveryDays) : cfg.upcoming.ratingsEveryDays;
  }
  return new Date(now.getTime() + (inTheaters ? Math.min(days, cfg.theaters.ratingsEveryDays) : days) * 86_400_000);
}
