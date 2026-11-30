/**
 * Where a movie stands right now, for the movie page (one place, so every page words it the same way).
 *   theaters: in theaters in the viewer's country (flag set by the daily theaters step), not streaming yet
 *   theaters+home: in theaters and also available at home
 *   home: available at home, not in theaters
 *   upcoming: a home date is announced and still ahead
 *   none: none of the above
 */
import { SYNC_CONFIG } from "../sync/config";
import { comingLine, outLabel } from "./coming-soon";
import { REFERENCE_COUNTRY, countryShort, type CountryCode } from "./countries";
import { fallbackSuffix } from "./date-fallback";
import { addDays, daysBetween, fmtDate, fmtShort, todayUS } from "./format";

export type MovieStatus = "theaters" | "theaters+home" | "home" | "upcoming" | "none";

export function movieStatus(
  m: { inTheaters: boolean; isAvailable: boolean; homeReleaseDate: string | null },
  today: string = todayUS(),
): MovieStatus {
  if (m.inTheaters) return m.isAvailable ? "theaters+home" : "theaters";
  if (m.isAvailable) return "home";
  return m.homeReleaseDate && m.homeReleaseDate > today ? "upcoming" : "none";
}

/** "In theaters now · opened Nov 20" (null when it isn't in theaters). */
export function theatersLine(m: { inTheaters: boolean; usTheatricalDate: string | null }, today: string = todayUS()): string | null {
  if (!m.inTheaters) return null;
  return m.usTheatricalDate ? `In theaters now · opened ${fmtShort(m.usTheatricalDate, today)}` : "In theaters now";
}

/* ── The same question for any movie (search results, any-movie pages): streaming / in theaters / coming / not streaming in the US. ──
 * Unlike `movieStatus` above this also works for movies the daily theaters step never saw, from the US release dates. */

export type ReleaseStatus =
  /** On a subscription / free service (`rentBuyOnly` false) or only to rent or buy (`rentBuyOnly` true). */
  | { kind: "streaming"; rentBuyOnly: boolean }
  | { kind: "theaters" }
  /**
   * `via`: what the date is, when we know: "theaters" (US theatrical opening), "home" (a US digital date; `service` = the service
   * when TMDB names one for it, e.g. "Netflix"). No `via` = TMDB's own release date only.
   */
  | { kind: "coming"; date: string; via?: "theaters" | "home"; service?: string | null; /** The announced date is today or just past and it isn't on a service yet (release-day gap): "Out today". */ out?: boolean; /** "Out today" / "Out Nov 24 · arriving on services", with `out`. */ outText?: string; /** The date is the reference country's (none announced in the viewer's country): marked in the UI. */ fallback?: boolean }
  | { kind: "none" };

/** A US theatrical run older than this, with no sign of a home release, is treated as over ("Not streaming in the US"). */
export const THEATER_WINDOW_DAYS = 120;

export type StatusInput = {
  /** Offer types we know of (availability rows, any provider): "flatrate" | "free" | "ads" | "rent" | "buy". */
  offerTypes: string[];
  usTheatricalDate: string | null;
  usDigitalDate?: string | null;
  usPhysicalDate?: string | null;
  mdblistDigitalDate?: string | null;
  /** TMDB's own (worldwide earliest) release date: the only date many unreleased movies have. */
  tmdbReleaseDate?: string | null;
  /** Our daily theaters step flagged it as playing in US theaters. */
  inTheaters?: boolean;
  /** The announced home date the Coming soon sync stored (with the service's name for a streaming premiere), when it is the one in `usDigitalDate`. */
  upcomingHome?: { date: string; serviceName: string | null; fallback?: boolean } | null;
  /** The digital / physical dates above are the reference country's (this country has none). */
  homeFallback?: boolean;
  today: string;
};

const STREAM = new Set(["flatrate", "free", "ads"]);

export function releaseStatus(i: StatusInput): ReleaseStatus {
  const { today } = i;
  if (i.offerTypes.some((t) => STREAM.has(t))) return { kind: "streaming", rentBuyOnly: false };
  if (i.offerTypes.length > 0) return { kind: "streaming", rentBuyOnly: true };

  const home = [i.usDigitalDate, i.usPhysicalDate, i.mdblistDigitalDate].filter((d): d is string => !!d).sort()[0] ?? null;
  const theatrical = i.usTheatricalDate;

  const homeVia = (date: string): ReleaseStatus => ({
    kind: "coming",
    date,
    // A digital date (TMDB's, or MDBList's one the Coming soon sync stored; not a physical one) is "Digital Dec 9"; the service is only known for the date the sync stored.
    ...(date === i.usDigitalDate || i.upcomingHome?.date === date ? { via: "home" as const, service: i.upcomingHome?.date === date ? i.upcomingHome.serviceName : null } : {}),
    ...((i.upcomingHome?.date === date ? i.upcomingHome.fallback : i.homeFallback) ? { fallback: true } : {}),
  });
  if (theatrical && theatrical > today) return { kind: "coming", date: theatrical, via: "theaters" };
  if (i.inTheaters) return { kind: "theaters" };
  // Release-day gap: the announced home date has come (within the grace period) but nothing is streaming / for rent yet.
  const held = i.upcomingHome;
  if (held && held.date <= today && held.date >= addDays(today, -SYNC_CONFIG.upcoming.arrivalGraceDays)) {
    return { kind: "coming", date: held.date, via: "home", service: held.serviceName, out: true, outText: outLabel(held.date, today, "home"), ...(held.fallback ? { fallback: true } : {}) };
  }
  if (theatrical) {
    const atHome = !!home && home <= today;
    if (!atHome && daysBetween(theatrical, today) <= THEATER_WINDOW_DAYS) return { kind: "theaters" };
    if (home && home > today) return homeVia(home);
    return { kind: "none" };
  }
  if (home && home > today) return homeVia(home);
  if (i.tmdbReleaseDate && i.tmdbReleaseDate > today) return { kind: "coming", date: i.tmdbReleaseDate };
  return { kind: "none" };
}

/** Short text for a list row or poster chip ("" = nothing to say: streaming shows logos instead). */
export function statusLabel(s: ReleaseStatus, today: string): string {
  switch (s.kind) {
    case "theaters":
      return "In theaters";
    case "coming":
      return s.out ? outLabel(s.date, today, s.via ?? "home", true) : `Coming ${fmtShort(s.date, today)}`;
    default:
      return "";
  }
}

/** The movie page's hero line. Streaming service names are added by the caller. */
export function heroStatusText(s: ReleaseStatus, country: CountryCode = REFERENCE_COUNTRY): string {
  switch (s.kind) {
    case "streaming":
      return s.rentBuyOnly ? "Available to rent or buy" : "Streaming";
    case "theaters":
      return "In theaters";
    case "coming":
      // "In theaters Dec 5" / "On Netflix Dec 12" / "Digital Dec 9" when we know what the date is; "Out today" once it has come.
      if (s.out && s.outText) return s.outText + (s.fallback ? fallbackSuffix() : "");
      return (s.via ? comingLine(s.via, s.date, s.service ?? null) : `Coming ${fmtDate(s.date)}`) + (s.fallback ? fallbackSuffix() : "");
    default:
      return `Not streaming in ${countryShort(country)}`;
  }
}

/**
 * A movie we know only from a TMDB search result (no US dates): "Coming <date>" for a future release, else nothing.
 * (Anything already out that matters is in our database, with real US dates.)
 */
export function searchStatusFromTmdb(releaseDate: string | null | undefined, today: string): ReleaseStatus {
  return releaseDate && releaseDate > today ? { kind: "coming", date: releaseDate } : { kind: "none" };
}
