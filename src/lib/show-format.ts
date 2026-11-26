/** Pure display helpers for TV (poster chips, years running, the run line). No clock except the `today` passed in. Shared by server and browser. */
import { soonChip as movieSoonChip, weekLabel } from "./coming-soon";
import { daysBetween, fmtShort, todayUS } from "./format";
import { ENDED_STATUSES } from "./show-filters";

/** TMDB's JustWatch-powered "where to watch" page for a show: where every service logo links (no direct links for TV yet). */
export const tmdbShowWatchUrl = (tmdbId: number) => `https://www.themoviedb.org/tv/${tmdbId}/watch?locale=US`;

export const isEndedStatus = (status: string | null | undefined): boolean => !!status && (ENDED_STATUSES as readonly string[]).includes(status);

/** "2022–present" while it is still going, "2019–2024" / "2019" once ended. `lastAirDate` is the last aired episode. */
export function showYears(s: { firstAirDate: string | null; lastAirDate: string | null; status: string | null }, today: string = todayUS()): string | null {
  if (!s.firstAirDate) return null;
  const a = s.firstAirDate.slice(0, 4);
  if (!isEndedStatus(s.status)) return Number(a) > Number(today.slice(0, 4)) ? a : `${a}–present`;
  const b = (s.lastAirDate ?? s.firstAirDate).slice(0, 4);
  return a === b ? a : `${a}–${b}`;
}

export type ShowDates = {
  latestSeasonNumber: number | null;
  latestSeasonAirDate: string | null;
  nextSeasonNumber: number | null;
  nextSeasonAirDate: string | null;
  nextEpisodeAirDate: string | null;
  status: string | null;
};

/**
 * The poster chip on Now: **"New ep Dec 2"** when an episode of the airing season comes within a week (a season premiere is not "new
 * ep"), else **"S5 · Jun 25"** (the latest season's premiere; "S5 · 2019" when it is two or more calendar years back, like the movie
 * chips), else "Ended" / "S1". `recent` = the latest season premiered in the last 7 days ("New this week").
 */
export function showChip(s: ShowDates, today: string = todayUS()): { label: string; recent: boolean } {
  const recent = !!s.latestSeasonAirDate && daysBetween(s.latestSeasonAirDate, today) >= 0 && daysBetween(s.latestSeasonAirDate, today) <= 7;
  if (s.nextEpisodeAirDate && s.nextEpisodeAirDate !== s.nextSeasonAirDate) {
    const n = daysBetween(today, s.nextEpisodeAirDate);
    if (n >= 0 && n <= 7) return { label: `New ep ${fmtShort(s.nextEpisodeAirDate, today)}`, recent };
  }
  if (s.latestSeasonNumber !== null && s.latestSeasonAirDate) {
    const old = Number(s.latestSeasonAirDate.slice(0, 4)) <= Number(today.slice(0, 4)) - 2;
    return { label: `S${s.latestSeasonNumber} · ${old ? s.latestSeasonAirDate.slice(0, 4) : fmtShort(s.latestSeasonAirDate, today)}`, recent };
  }
  if (isEndedStatus(s.status)) return { label: "Ended", recent };
  return { label: s.latestSeasonNumber !== null ? `S${s.latestSeasonNumber}` : "New", recent };
}

export type ShowSoon = {
  /** The announced season (1 = a series premiere). */
  seasonNumber: number;
  date: string;
  /** "series" for a series premiere, "season" for a new season of a show that has aired. */
  kind: "series" | "season";
  /** Poster chip: "S6 · Dec 8" ("S6 · Out today" / "S6 · Out Dec 1" once the day has come and it isn't on a service yet). */
  chip: string;
  /** Movie-style relative chip: "Tomorrow", "In 3 days", "Mon Dec 8", "Out today". */
  relative: string;
  /** Week group (Friday–Thursday): "Out now", "This week", "Next week", "Fri, Dec 12". */
  week: string;
  /** The date has come but the show isn't on a service yet (release-day grace). */
  out: boolean;
};

/** The Coming soon info of a show, or null without an announced date. */
export function showSoon(s: ShowDates, today: string = todayUS()): ShowSoon | null {
  if (!s.nextSeasonAirDate) return null;
  const n = s.nextSeasonNumber ?? 1;
  const d = s.nextSeasonAirDate;
  const out = d <= today;
  const when = out ? (d >= today ? "Out today" : `Out ${fmtShort(d, today)}`) : fmtShort(d, today);
  return {
    seasonNumber: n,
    date: d,
    kind: s.latestSeasonAirDate ? "season" : "series",
    chip: `S${n} · ${when}`,
    relative: movieSoonChip(d, today, "home"),
    week: weekLabel(d, today),
    out,
  };
}

/** "5 seasons" / "1 season", or null when none has aired. */
export const seasonsLabel = (n: number | null): string | null => (n ? `${n} ${n === 1 ? "season" : "seasons"}` : null);

/**
 * Where the show is in its run (the show page's second status line): "Ended · Latest season Jun 25, 2026", "Season 3 premieres Mar 4",
 * "Season 4 airing · New episode Dec 2", "Season 3 in production", "Latest season Jun 25, 2026". Full year when it isn't this year's.
 */
export function showRunLine(s: ShowDates, today: string = todayUS()): string | null {
  const latest = s.latestSeasonAirDate ? `Latest season ${fmtShort(s.latestSeasonAirDate, today)}` : null;
  if (s.status === "Ended" || s.status === "Canceled") return latest ? `${s.status} · ${latest}` : s.status;
  if (s.nextSeasonAirDate) {
    const n = s.nextSeasonNumber ?? 1;
    return `Season ${n} ${s.nextSeasonAirDate <= today ? "premieres today" : `premieres ${fmtShort(s.nextSeasonAirDate, today)}`}`;
  }
  if (s.nextEpisodeAirDate && s.latestSeasonNumber !== null) return `Season ${s.latestSeasonNumber} airing · New episode ${fmtShort(s.nextEpisodeAirDate, today)}`;
  if (s.status === "In Production" || s.status === "Planned" || s.status === "Pilot") return s.latestSeasonNumber !== null ? `Season ${s.latestSeasonNumber + 1} in production` : "In production";
  return latest;
}
