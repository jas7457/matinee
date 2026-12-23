/**
 * One movie's facts in one country, from the TMDB details every sync already fetches (`release_dates` and `watch/providers` carry every
 * country; docs/country-plan.md §4). Pure: no I/O. `syncMovie` calls it once per synced country; the reference country (the US) goes through
 * the very same function and is also written to the legacy `movies` columns until the cleanup step.
 *
 * Dates: a country's own TMDB dates first. When it has none, the reference country's stand in for the *at-home* dates (digital, physical,
 * and so the release anchor and the home date) and the announced digital date of Coming soon: those are marked as borrowed
 * (`homeDateFallback`, `upcomingHomeFallback`) and the UI says so. Theatrical dates, "in theaters" and the announced theatrical date are
 * never borrowed: TMDB's Canadian theatrical data is thin, and a guessed date would be a wrong promise.
 */
import { REFERENCE_COUNTRY, todayIn, type CountryCode } from "../lib/countries";
import type { TmdbMovieDetails, TmdbProvider } from "../lib/tmdb";
import {
  extractAvailability,
  extractCertification,
  extractReleaseDates,
  firstUsRelease,
  homeReleaseDate,
  isListed,
  looksLikePreorder,
  type AvailabilityRow,
  type UsReleaseDates,
} from "./logic";
import { SYNC_CONFIG } from "./config";
import { extractReleases, NO_UPCOMING, upcomingFields, type UpcomingFields } from "./upcoming-logic";
import { mapProvider } from "../lib/services";

export interface CountryFactsInput {
  country: CountryCode;
  movie: Pick<TmdbMovieDetails, "release_dates" | "watch/providers" | "adult" | "vote_count" | "popularity" | "poster_path">;
  runtime: number | null;
  /** MDBList's IMDb vote count and digital date for the title (global; the digital date only counts through the borrowing rule). */
  imdbVotes: number | null;
  mdblistDigitalDate: string | null;
  /** The country's stored row before this sync, if any (what "first seen" and the tracking start build on). */
  firstSeenAvailable: string | null;
  /** The country's stored row had an announced home date (it was in Coming soon at the last read). Optional: false when absent. */
  wasComingSoon?: boolean;
  /** The day we started tracking this country (first-seen dates before / on it only mean "already there"). */
  trackingStarted: string | null;
  /** The country's data is still being collected for the first time: nothing is "first seen" yet (see sync_state `country_ready`). */
  bootstrapping: boolean;
  now: Date;
}

export interface CountryFacts {
  country: CountryCode;
  rows: AvailabilityRow[];
  providers: TmdbProvider[];
  isAvailable: boolean;
  isListed: boolean;
  firstSeenAvailable: string | null;
  certification: string | null;
  /** This country's own TMDB theatrical date (never borrowed). */
  theatricalDate: string | null;
  /** Digital / physical dates: the country's own, else the reference country's. */
  digitalDate: string | null;
  physicalDate: string | null;
  firstReleaseDate: string | null;
  homeReleaseDate: string | null;
  homeDateFallback: boolean;
  upcomingTheatricalDate: string | null;
  upcomingHomeDate: string | null;
  upcomingHomeService: string | null;
  upcomingHomeFallback: boolean;
}

const borrowed = (own: string | null, ref: string | null, borrow: boolean) => own ?? (borrow ? ref : null);

const earliest = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : (a ?? b));

/**
 * The dates this country uses for anything about "when did it come out": its own, with the reference country's filling the gaps. The
 * theatrical date is the earlier of the two (a film released in the US years ago is not new because Canada got a re-release).
 */
export function mergedDates(own: UsReleaseDates, ref: UsReleaseDates, borrow: boolean): UsReleaseDates {
  return {
    usTheatricalDate: borrow ? earliest(own.usTheatricalDate, ref.usTheatricalDate) : own.usTheatricalDate,
    usDigitalDate: borrowed(own.usDigitalDate, ref.usDigitalDate, borrow),
    usPhysicalDate: borrowed(own.usPhysicalDate, ref.usPhysicalDate, borrow),
  };
}

export function countryFacts(i: CountryFactsInput): CountryFacts {
  const { country, movie } = i;
  const borrow = country !== REFERENCE_COUNTRY;
  // Same clocks as the sync always used: the UTC day for "first seen" and pre-orders, the country's own day for announced dates.
  const utcDay = i.now.toISOString().slice(0, 10);
  const today = todayIn(country, i.now);
  const results = movie.release_dates?.results;
  const own = extractReleaseDates(results, country);
  const ref = borrow ? extractReleaseDates(results, REFERENCE_COUNTRY) : own;
  const merged = mergedDates(own, ref, borrow);

  const { rows, providers } = extractAvailability(movie, country);
  const preorder = looksLikePreorder({ usTheatricalDate: merged.usTheatricalDate, usDigitalDate: merged.usDigitalDate, types: rows.map((r) => r.type) }, utcDay);
  const isAvailable = rows.length > 0 && !preorder;
  // While a country is being collected for the first time every title would be "first seen today"; that is not news.
  // A sighting before the announced digital date, by a title that was still in Coming soon at the last read, was a pre-order (offers that
  // came and went: Club Kid "seen" Dec 6, digital Dec 22): it must not pull the home date back before the release day.
  const preorderSighting = !!i.wasComingSoon && !!i.firstSeenAvailable && !!merged.usDigitalDate && i.firstSeenAvailable < merged.usDigitalDate;
  const firstSeenAvailable = (preorderSighting ? null : i.firstSeenAvailable) ?? (isAvailable && !i.bootstrapping ? utcDay : null);

  const homeInput = (d: UsReleaseDates, mdblist: string | null) => ({ ...d, mdblistDigitalDate: mdblist, firstSeenAvailable, trackingStarted: i.trackingStarted });
  const home = homeReleaseDate(homeInput(merged, i.mdblistDigitalDate));
  // Borrowed when the country's own dates alone would have said something else (they have no digital / physical date, so the best guess differs).
  const homeOwn = borrow ? homeReleaseDate(homeInput(own, null)) : home;
  const homeDateFallback = borrow && !!home && home !== homeOwn;

  const listed = isListed({
    adult: !!movie.adult,
    runtime: i.runtime,
    isAvailable,
    ...merged,
    tmdbVoteCount: movie.vote_count ?? null,
    imdbVotes: i.imdbVotes,
  });

  const upcoming = upcomingFor({ ...i, today, own, ref, merged, borrow, isAvailable, rows, providers });

  return {
    country,
    rows,
    providers,
    isAvailable,
    isListed: listed,
    firstSeenAvailable,
    certification: extractCertification(results, country),
    theatricalDate: own.usTheatricalDate,
    digitalDate: merged.usDigitalDate,
    physicalDate: merged.usPhysicalDate,
    firstReleaseDate: firstUsRelease(merged),
    homeReleaseDate: home,
    homeDateFallback,
    upcomingTheatricalDate: upcoming.theatricalDate,
    upcomingHomeDate: upcoming.homeDate,
    upcomingHomeService: upcoming.homeService,
    upcomingHomeFallback: upcoming.homeFallback,
  };
}

/**
 * "Coming soon" fields for one country. Theatrical and home dates come from the country's own TMDB entries; only when the country has no
 * digital entry at all does the reference country's announced digital date stand in (marked). An old movie's re-release or new streaming
 * deal stays out, judged on the merged dates (the first release anywhere we know of).
 */
function upcomingFor(i: CountryFactsInput & { today: string; own: UsReleaseDates; ref: UsReleaseDates; merged: UsReleaseDates; borrow: boolean; isAvailable: boolean; rows: AvailabilityRow[]; providers: TmdbProvider[] }): UpcomingFields & { homeFallback: boolean } {
  const { movie, today } = i;
  const none = { ...NO_UPCOMING, homeFallback: false };
  const first = firstUsRelease(i.merged);
  if (first && first < SYNC_CONFIG.releaseCutoff) return none;

  const results = movie.release_dates?.results;
  const ownRel = extractReleases(results, i.country);
  const refRel = i.borrow ? extractReleases(results, REFERENCE_COUNTRY) : ownRel;
  const onServices = [...new Set(i.rows.filter((r) => r.type !== "rent" && r.type !== "buy").map((r) => mapProvider(i.providers.find((p) => p.provider_id === r.providerId)!).key))];
  const hasCertification = ownRel.hasCertification || refRel.hasCertification;
  // The cutoff was judged above on the merged dates: switch the per-call check off.
  const NO_CUTOFF = "0000-01-01";
  const base = {
    adult: !!movie.adult, runtime: i.runtime, posterPath: movie.poster_path ?? null, popularity: movie.popularity ?? null, voteCount: movie.vote_count ?? null,
    hasCertification, imdbVotes: i.imdbVotes, isAvailable: i.isAvailable, onServices,
  };
  const mine = upcomingFields({ ...base, usTheatricalDate: i.own.usTheatricalDate, usDigitalDate: i.own.usDigitalDate, usPhysicalDate: i.own.usPhysicalDate, releases: ownRel.releases, mdblistDigitalDate: i.borrow ? null : i.mdblistDigitalDate }, today, SYNC_CONFIG.upcoming, NO_CUTOFF);
  if (mine.homeDate || !i.borrow) return { ...mine, homeFallback: false };
  // The country has no digital entry of its own: the reference country's announced digital date stands in (and MDBList's date, which is reference-country data).
  if (ownRel.releases.some((r) => r.type === 4)) return { ...mine, homeFallback: false };
  const lent = upcomingFields(
    { ...base, usTheatricalDate: i.merged.usTheatricalDate, usDigitalDate: i.ref.usDigitalDate, usPhysicalDate: i.ref.usPhysicalDate, releases: refRel.releases, mdblistDigitalDate: i.mdblistDigitalDate },
    today,
    SYNC_CONFIG.upcoming,
    NO_CUTOFF,
  );
  return { theatricalDate: mine.theatricalDate, homeDate: lent.homeDate, homeService: lent.homeService, homeFallback: !!lent.homeDate };
}
