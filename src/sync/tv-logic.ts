/** Pure TV sync logic (no I/O) so it can be unit-tested with fixtures. Rules: PLAN.md → TV shows. */
import type { ShowNetwork, ShowSeason } from "../db/schema";
import { REFERENCE_COUNTRY, tmdbRegion, type CountryCode } from "../lib/countries";
import { addDays, daysBetween } from "../lib/format";
import { knownServiceKey } from "../lib/services";
import type { TmdbTvDetails } from "../lib/tmdb";
import { SYNC_CONFIG } from "./config";
import { rtBlankRetryDays } from "./logic";

type TvCfg = typeof SYNC_CONFIG.tv;
const cfgOf = (cfg: typeof SYNC_CONFIG) => cfg.tv;

export type NextSeason = { number: number; airDate: string };
export type SeasonDates = {
  /** Specials (season 0) excluded; null when nothing has aired yet. */
  numberOfSeasons: number | null;
  numberOfEpisodes: number | null;
  latest: NextSeason | null;
  next: NextSeason | null;
  nextEpisodeAirDate: string | null;
  seasons: ShowSeason[];
};

const day = (iso: string | null | undefined): string | null => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);

/**
 * Where a show is in its run, from TMDB's season list (`today` = the US date).
 * - Specials (season 0) never count: not in the counts, not "the latest season".
 * - **Latest** season = the highest-numbered season with an air date on or before today.
 * - **Next** season = the earliest future-dated season above it; else the next episode when it is episode 1 of a later season; else
 *   the series premiere (first air date still ahead).
 * - A season with no date yet is neither (TMDB lists announced seasons without a date).
 */
export function seasonDates(d: Pick<TmdbTvDetails, "seasons" | "first_air_date" | "next_episode_to_air" | "number_of_seasons" | "number_of_episodes" | "last_air_date">, today: string): SeasonDates {
  const list = (d.seasons ?? []).filter((s) => s.season_number > 0).sort((a, b) => a.season_number - b.season_number);
  const seasons: ShowSeason[] = list.map((s) => ({ n: s.season_number, airDate: day(s.air_date), episodes: s.episode_count ?? 0 }));
  const first = day(d.first_air_date);
  const started = !!first && first <= today;
  const datedAired = seasons.filter((s) => s.airDate && s.airDate <= today);
  let latest: NextSeason | null = null;
  if (datedAired.length) {
    const s = datedAired[datedAired.length - 1];
    latest = { number: s.n, airDate: s.airDate! };
  } else if (started) {
    // It has started but TMDB has no dated season: season 1 (or the only entry) is airing since the first air date.
    latest = { number: seasons[0]?.n ?? 1, airDate: first! };
  }

  let next: NextSeason | null = null;
  const futureSeasons = seasons.filter((s) => s.airDate && s.airDate > today && (!latest || s.n > latest.number));
  if (futureSeasons.length) {
    const s = futureSeasons.sort((a, b) => a.airDate!.localeCompare(b.airDate!) || a.n - b.n)[0];
    next = { number: s.n, airDate: s.airDate! };
  } else {
    const ne = d.next_episode_to_air;
    const ned = day(ne?.air_date);
    if (ne && ned && ned > today && ne.episode_number === 1 && (ne.season_number ?? 0) > 0 && (!latest || (ne.season_number ?? 0) > latest.number)) {
      next = { number: ne.season_number!, airDate: ned };
    } else if (!latest && first && first > today) {
      next = { number: 1, airDate: first };
    }
  }

  let numberOfSeasons: number | null = null;
  let numberOfEpisodes: number | null = null;
  if (latest) {
    if (seasons.length) {
      const counted = seasons.filter((s) => s.n <= latest!.number);
      numberOfSeasons = counted.length;
      numberOfEpisodes = counted.reduce((n, s) => n + s.episodes, 0);
    } else {
      numberOfSeasons = d.number_of_seasons && d.number_of_seasons > 0 ? d.number_of_seasons : 1;
      numberOfEpisodes = d.number_of_episodes ?? null;
    }
  }
  const nextEp = day(d.next_episode_to_air?.air_date);
  return { numberOfSeasons, numberOfEpisodes, latest, next, nextEpisodeAirDate: nextEp && nextEp >= today ? nextEp : null, seasons };
}

/** Typical episode length in minutes: TMDB's list (first non-zero), else the last episode's runtime. */
export function episodeRunTime(d: Pick<TmdbTvDetails, "episode_run_time" | "last_episode_to_air">): number | null {
  const v = (d.episode_run_time ?? []).find((n) => n > 0) ?? d.last_episode_to_air?.runtime ?? null;
  return v && v > 0 ? v : null;
}

/** A country's content rating ("TV-MA", "18+"), or null. */
export function contentRating(d: Pick<TmdbTvDetails, "content_ratings">, country: CountryCode = REFERENCE_COUNTRY): string | null {
  return d.content_ratings?.results?.find((r) => r.iso_3166_1 === tmdbRegion(country))?.rating?.trim() || null;
}

/** The US content rating (the reference country's). */
export const usContentRating = (d: Pick<TmdbTvDetails, "content_ratings">): string | null => contentRating(d, REFERENCE_COUNTRY);

/** Network names that are stores, not services a show is "on" (a network called "YouTube" is not the rental store). */
const NOT_NETWORK_SERVICES = new Set(["apple-tv-store", "amazon-video", "fandango-at-home", "google-play", "youtube"]);

/** Compact networks with the service key when the network is one of ours (Netflix, Hulu, HBO → hbo-max, Apple TV+ → apple-tv). */
export function compactNetworks(d: Pick<TmdbTvDetails, "networks">): ShowNetwork[] {
  return (d.networks ?? []).map((n) => {
    // TMDB renamed "Apple TV+" to "Apple TV": here that is the subscription, never the store.
    const key = /^apple tv\+?$/i.test(n.name.trim()) ? "apple-tv" : knownServiceKey(n.name);
    return { id: n.id, name: n.name, logo: n.logo_path ?? null, service: key && !NOT_NETWORK_SERVICES.has(key) ? key : null };
  });
}

/** The era (notability bar) of a show by the year it first aired; no date = the strictest era. */
export function showEraFor(firstAirDate: string | null, cfg = SYNC_CONFIG): TvCfg["eras"][number] {
  const eras = [...cfgOf(cfg).eras].sort((a, b) => b.fromYear - a.fromYear);
  if (!firstAirDate) return eras[eras.length - 1];
  const year = Number(firstAirDate.slice(0, 4));
  return eras.find((e) => year >= e.fromYear) ?? eras[eras.length - 1];
}

export interface ShowListingInput {
  adult: boolean;
  genreIds: readonly number[];
  isAvailable: boolean;
  firstAirDate: string | null;
  lastAirDate: string | null;
  latestSeasonAirDate: string | null;
  nextSeasonAirDate: string | null;
  tmdbVoteCount: number | null;
  tmdbPopularity: number | null;
  imdbVotes: number | null;
}

/** An announced season / series premiere that still counts for Coming soon: ahead within the window, or just out (release-day grace). */
export function hasUpcoming(nextSeasonAirDate: string | null, today: string, cfg = SYNC_CONFIG): boolean {
  if (!nextSeasonAirDate) return false;
  const tv = cfgOf(cfg);
  return nextSeasonAirDate >= addDays(today, -tv.arrivalGraceDays) && nextSeasonAirDate <= addDays(today, tv.soonWindowDays);
}

/** Does the show belong in the catalog by date? First aired on / after `listFrom`, or any season / episode since (long-running shows). */
export function inShowCatalog(m: Pick<ShowListingInput, "firstAirDate" | "lastAirDate" | "latestSeasonAirDate" | "nextSeasonAirDate">, cfg = SYNC_CONFIG): boolean {
  const from = cfgOf(cfg).listFrom;
  return [m.firstAirDate, m.lastAirDate, m.latestSeasonAirDate, m.nextSeasonAirDate].some((d) => !!d && d >= from);
}

export const hasExcludedGenre = (genreIds: readonly number[], cfg = SYNC_CONFIG) => genreIds.some((g) => cfgOf(cfg).excludedGenres.includes(g));

/** Everything in the catalog rules except notability (decides whether ratings are worth fetching). */
export function passesShowBaseFilter(m: Omit<ShowListingInput, "tmdbVoteCount" | "tmdbPopularity" | "imdbVotes">, today: string, cfg = SYNC_CONFIG): boolean {
  if (m.adult || hasExcludedGenre(m.genreIds, cfg) || !inShowCatalog(m, cfg)) return false;
  return m.isAvailable || hasUpcoming(m.nextSeasonAirDate, today, cfg);
}

/**
 * Notable enough: TMDB votes or IMDb votes at least the era's bar (older eras need more), or popularity in the newest era (no votes
 * yet), or (not on a service yet, a premiere ahead) a modest popularity.
 */
export function isShowNotable(m: Pick<ShowListingInput, "firstAirDate" | "isAvailable" | "nextSeasonAirDate" | "tmdbVoteCount" | "tmdbPopularity" | "imdbVotes">, today: string, cfg = SYNC_CONFIG): boolean {
  const era = showEraFor(m.firstAirDate, cfg);
  if ((m.tmdbVoteCount ?? 0) >= era.minTmdbVotes || (m.imdbVotes ?? 0) >= era.minImdbVotes) return true;
  if (era.minPopularity !== null && (m.tmdbPopularity ?? 0) >= era.minPopularity) return true;
  return !m.isAvailable && hasUpcoming(m.nextSeasonAirDate, today, cfg) && (m.tmdbPopularity ?? 0) >= cfgOf(cfg).upcomingMinPopularity;
}

export function isShowListed(m: ShowListingInput, today: string, cfg = SYNC_CONFIG): boolean {
  return passesShowBaseFilter(m, today, cfg) && isShowNotable(m, today, cfg);
}

export type RefreshTier = "airing" | "returning" | "ended";
export interface TierInput {
  status: string | null;
  latestSeasonAirDate: string | null;
  nextSeasonAirDate: string | null;
  nextEpisodeAirDate: string | null;
}

/**
 * How often a tracked show's details / availability are re-checked:
 * - **airing** (daily): in production / planned / pilot, a season in the last 90 days, or a season / episode coming within 90 days;
 * - **returning** (every 3 days): other returning series;
 * - **ended** (weekly): ended, canceled, and anything else.
 */
export function refreshTier(m: TierInput, today: string, cfg = SYNC_CONFIG): RefreshTier {
  const tv = cfgOf(cfg);
  if (m.status === "In Production" || m.status === "Planned" || m.status === "Pilot") return "airing";
  const recent = (d: string | null) => !!d && daysBetween(d, today) >= 0 && daysBetween(d, today) <= tv.airingDays;
  const soon = (d: string | null) => !!d && daysBetween(today, d) >= -tv.arrivalGraceDays && daysBetween(today, d) <= tv.airingDays;
  if (recent(m.latestSeasonAirDate) || soon(m.nextSeasonAirDate) || soon(m.nextEpisodeAirDate)) return "airing";
  return m.status === "Returning Series" ? "returning" : "ended";
}

/** Is a tracked show due for a details / availability re-check? (6 h of slack so a slightly early run doesn't skip a whole interval.) */
export function showDetailsDue(m: TierInput & { detailsFetchedAt: Date | null }, now: Date, cfg = SYNC_CONFIG): boolean {
  if (!m.detailsFetchedAt) return true;
  const every = cfgOf(cfg).detailsEveryDays[refreshTier(m, todayOf(now), cfg)];
  if (every <= 1) return true;
  return now.getTime() - m.detailsFetchedAt.getTime() >= every * 86_400_000 - 6 * 3_600_000;
}
const todayOf = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);

/** Days until a show's next scores refresh (MDBList): recently active shows every 2–7 days, others monthly, long-ended ones every 90 days. */
export function showRatingsIntervalDays(m: TierInput & { lastAirDate?: string | null }, today: string, cfg = SYNC_CONFIG): number {
  const r = cfgOf(cfg).mdblist;
  const within = (d: string | null, past: number, future: number) => {
    if (!d) return false;
    const n = daysBetween(today, d); // > 0: ahead
    return n >= -past && n <= future;
  };
  if (within(m.latestSeasonAirDate, 30, 0) || within(m.nextEpisodeAirDate, 0, 7) || within(m.nextSeasonAirDate, 0, 30)) return r.activeEveryDays;
  if (within(m.latestSeasonAirDate, 90, 0) || within(m.nextSeasonAirDate, 0, 90)) return r.recentEveryDays;
  const ended = m.status === "Ended" || m.status === "Canceled";
  const last = m.lastAirDate ?? m.latestSeasonAirDate;
  if (ended && last && daysBetween(last, today) > 365) return r.oldEndedEveryDays;
  return r.otherEveryDays;
}

export function nextShowRefreshAt(
  m: TierInput & { lastAirDate?: string | null },
  now: Date,
  cfg = SYNC_CONFIG,
  /** The ratings as stored after this fetch: a blank Tomatometer on a listed, recent / reviewed show gets the short retry (`rtBlankRetry`). */
  stored?: { rtCritic: number | null; metacriticCount: number | null; listed: boolean; rtBlankRuns: number },
): Date {
  let days = showRatingsIntervalDays(m, todayOf(now), cfg);
  const newest = [m.lastAirDate, m.latestSeasonAirDate].filter((d): d is string => !!d).sort().pop() ?? null;
  const retry = stored ? rtBlankRetryDays(stored, newest, now, cfg) : null;
  if (retry !== null) days = Math.min(days, retry);
  return new Date(now.getTime() + days * 86_400_000);
}
