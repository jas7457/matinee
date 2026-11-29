/**
 * TV tracking rules, all pure (no I/O, client-safe, unit-tested in tv-tracking.test.ts): release days ("drops") and their labels,
 * progress ("up next", "caught up", counts), automatic shelf changes, and which notifications a user wants. See PLAN.md → "TV tracking & notifications".
 */
import type { TvDropPayload, TvSeasonPayload, TvServicesPayload } from "../db/schema";
import { addDays, fmtShort } from "./format";

/* ───────────────────────── episodes, drops ───────────────────────── */

/** An episode as the rules see it. `airDate` null = no date (not aired). Season 0 = specials. */
export type EpisodeLite = { season: number; episode: number; airDate: string | null };

export type DropKind = "episode" | "episodes" | "premiere" | "part" | "season";

/**
 * A release day: the episodes of ONE season that share an air date. Kinds, in this order of precedence:
 *  - `season`: the whole season at once (≥ 2 episodes, every episode of the season),
 *  - `part`: the season is split into several multi-episode days that make up most of it (Wednesday S2: 4 + 4): "Part N",
 *  - `premiere`: a multi-episode day that opens the season (Hulu / Disney+ style: 3 episodes, then weekly),
 *  - `episodes`: some other multi-episode day (a double episode mid-season),
 *  - `episode`: one episode (weekly shows).
 */
export type Drop = {
  season: number;
  /** The day, "YYYY-MM-DD" (a US date). */
  date: string;
  /** Episode numbers released that day, ascending. */
  episodes: number[];
  first: number;
  last: number;
  count: number;
  /** Episodes the season has (known), for "all 10 episodes". */
  total: number;
  kind: DropKind;
  /** 1-based, only for kind "part"; `parts` = how many parts the season has. */
  part: number | null;
  parts: number | null;
  /** The day includes the season's first episode: the season opens (a new series for season 1). */
  premiere: boolean;
};

/** A split season: multi-episode days must cover at least this share of the season (premiere 3 + weekly + a double finale isn't "parts"). */
export const PARTS_MIN_SHARE = 0.75;

/** Group ONE season's episodes into drops (undated episodes are left out). `declaredCount` = the season's episode count when TMDB lists more than we know. */
export function seasonDrops(eps: EpisodeLite[], declaredCount?: number | null): Drop[] {
  if (!eps.length) return [];
  const season = eps[0].season;
  const total = Math.max(eps.length, declaredCount ?? 0);
  const firstEp = Math.min(...eps.map((e) => e.episode));
  const byDate = new Map<string, number[]>();
  for (const e of eps) if (e.airDate) (byDate.get(e.airDate) ?? byDate.set(e.airDate, []).get(e.airDate)!).push(e.episode);
  const days = [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, ep]) => ({ date, ep: ep.sort((a, b) => a - b) }));
  const multi = days.filter((d) => d.ep.length >= 2);
  const split = multi.length >= 2 && multi.reduce((n, d) => n + d.ep.length, 0) / total >= PARTS_MIN_SHARE;
  let partNo = 0;
  return days.map(({ date, ep }): Drop => {
    const count = ep.length;
    const premiere = ep.includes(firstEp);
    let kind: DropKind = count === 1 ? "episode" : "episodes";
    let part: number | null = null;
    if (count >= 2 && count === total) kind = "season";
    else if (count >= 2 && split) {
      kind = "part";
      part = ++partNo;
    } else if (count >= 2 && premiere) kind = "premiere";
    return { season, date, episodes: ep, first: ep[0], last: ep[count - 1], count, total, kind, part, parts: split ? multi.length : null, premiere };
  });
}

/** Drops of a whole show (specials, season 0, are not release days), by date then season. `declared` = episode counts TMDB lists per season. */
export function showDrops(eps: EpisodeLite[], declared: Record<number, number | null | undefined> = {}): Drop[] {
  const bySeason = new Map<number, EpisodeLite[]>();
  for (const e of eps) if (e.season > 0) (bySeason.get(e.season) ?? bySeason.set(e.season, []).get(e.season)!).push(e);
  return [...bySeason.entries()].flatMap(([s, list]) => seasonDrops(list, declared[s])).sort((a, b) => (a.date === b.date ? a.season - b.season : a.date < b.date ? -1 : 1));
}

/** The stable id of a drop in `notifications.dedupe_key`: season + day, whatever the count (so a late-listed extra episode doesn't make a second alert). */
export const dropKey = (d: Pick<Drop, "season" | "date">) => `S${d.season}-${d.date}`;
/** Dedupe key of a season alert (announced / premiere). */
export const seasonKey = (season: number) => `S${season}`;

/* ───────────────────────── notification copy ───────────────────────── */

export type TvDropText = { showName: string; season: number; kind: DropKind; first: number; last: number; count: number; part: number | null };

/** "Severance: new episode, S2 E5" / "The Bear: Season 3 is out, all 10 episodes" / "Wednesday: Season 2 Part 2 is out, 4 episodes" / "Show: Season 1 is out, first 3 episodes". */
export function dropText(p: TvDropText): string {
  const s = p.season;
  switch (p.kind) {
    case "episode":
      return `${p.showName}: new episode, S${s} E${p.first}`;
    case "episodes":
      return `${p.showName}: new episodes, S${s} E${p.first}–${p.last}`;
    case "premiere":
      return `${p.showName}: Season ${s} is out, first ${p.count} episodes`;
    case "part":
      return `${p.showName}: Season ${s} Part ${p.part ?? 1} is out, ${p.count} episodes`;
    case "season":
      return `${p.showName}: Season ${s} is out, all ${p.count} episodes`;
  }
}

/** "Severance: Season 3 announced, coming Mar 4". `today` decides whether the year is shown. */
export function announcedText(p: { showName: string; season: number; date: string }, today?: string): string {
  return `${p.showName}: Season ${p.season} announced, coming ${fmtShort(p.date, today)}`;
}

/** "Severance is now on Netflix, Hulu" (up to 3 services). */
export function onServicesText(p: { showName: string; services: string[] }): string {
  const list = p.services.slice(0, 3).join(", ");
  return list ? `${p.showName} is now on ${list}` : `${p.showName} is now streaming`;
}

/** A stored TV payload with the show's CURRENT name and poster filled in (what `listNotifications` hands out; the stored payload has neither). */
export type TvResolved<P> = Omit<P, "showName" | "posterPath"> & { showName: string; posterPath: string | null };
/** The name a TV notification uses when the show is no longer in our table and an old row has no copy of it. */
export const UNKNOWN_SHOW_NAME = "A show you follow";

/** The line of any TV notification (the notifications page renders this; `today` only matters for the year of an announced date). */
export function tvNotificationText(n: { type: "tv_new_episodes" | "tv_season_premiere"; payload: TvResolved<TvDropPayload> } | { type: "tv_season_announced"; payload: TvResolved<TvSeasonPayload> } | { type: "tv_on_your_services"; payload: TvResolved<TvServicesPayload> }, today?: string): string {
  if (n.type === "tv_season_announced") return announcedText(n.payload, today);
  if (n.type === "tv_on_your_services") return onServicesText(n.payload);
  return dropText(n.payload);
}

/* ───────────────────────── progress ───────────────────────── */

export const epKey = (season: number, episode: number) => `${season}x${episode}`;
export const isAired = (e: { airDate: string | null }, today: string) => e.airDate !== null && e.airDate <= today;

export type SeasonProgress = {
  season: number;
  /** Episodes we know / that have aired / that the user watched (of the aired ones) / percentage of the aired ones watched (0–100, integer). */
  total: number;
  aired: number;
  watched: number;
  pct: number;
  /** All aired episodes watched and at least one has aired. */
  complete: boolean;
};

export type Progress = {
  /** Real seasons (1+), ascending; specials are in `specials` and never count. */
  seasons: SeasonProgress[];
  specials: SeasonProgress | null;
  aired: number;
  watched: number;
  pct: number;
  /** The next unwatched aired episode after the furthest one watched (the first aired episode when nothing is watched); null when caught up or nothing has aired. */
  upNext: { season: number; episode: number } | null;
  /** The latest aired episode is watched. */
  caughtUp: boolean;
  /** Every aired episode (gaps included) is watched. */
  complete: boolean;
  /** The user watched at least one real episode. */
  started: boolean;
  /** The latest aired episode (real seasons). */
  lastAired: { season: number; episode: number } | null;
  /** Aired episodes after the furthest one watched (all aired ones when nothing is watched): how far behind. */
  behind: number;
};

const byOrder = (a: { season: number; episode: number }, b: { season: number; episode: number }) => a.season - b.season || a.episode - b.episode;

function seasonStats(season: number, eps: EpisodeLite[], watched: Set<string>, today: string): SeasonProgress {
  const aired = eps.filter((e) => isAired(e, today));
  const w = aired.filter((e) => watched.has(epKey(e.season, e.episode))).length;
  return { season, total: eps.length, aired: aired.length, watched: w, pct: aired.length ? Math.floor((w / aired.length) * 100) : 0, complete: aired.length > 0 && w === aired.length };
}

/** Progress of one user through one show. `watched` = keys from `epKey`; watches of unknown episodes are ignored. Season 0 never counts. */
export function computeProgress(eps: EpisodeLite[], watched: Set<string>, today: string): Progress {
  const bySeason = new Map<number, EpisodeLite[]>();
  for (const e of eps) (bySeason.get(e.season) ?? bySeason.set(e.season, []).get(e.season)!).push(e);
  const real = [...bySeason.entries()].filter(([s]) => s > 0).sort(([a], [b]) => a - b);
  const seasons = real.map(([s, list]) => seasonStats(s, list, watched, today));
  const specialEps = bySeason.get(0);
  const specials = specialEps ? seasonStats(0, specialEps, watched, today) : null;

  const airedEps = real.flatMap(([, l]) => l.filter((e) => isAired(e, today))).sort(byOrder);
  const watchedAired = airedEps.filter((e) => watched.has(epKey(e.season, e.episode)));
  const furthest = watchedAired.length ? watchedAired[watchedAired.length - 1] : null;
  const lastAired = airedEps.length ? airedEps[airedEps.length - 1] : null;
  const caughtUp = !!lastAired && !!furthest && byOrder(furthest, lastAired) === 0;
  const next = airedEps.find((e) => !watched.has(epKey(e.season, e.episode)) && (!furthest || byOrder(e, furthest) > 0));
  const aired = airedEps.length;
  const w = watchedAired.length;
  return {
    seasons,
    specials,
    aired,
    watched: w,
    pct: aired ? Math.floor((w / aired) * 100) : 0,
    upNext: next ? { season: next.season, episode: next.episode } : null,
    caughtUp,
    complete: aired > 0 && w === aired,
    started: w > 0,
    lastAired: lastAired ? { season: lastAired.season, episode: lastAired.episode } : null,
    behind: furthest ? airedEps.filter((e) => byOrder(e, furthest) > 0).length : aired,
  };
}

/** Aired unwatched episodes that came out after `sinceDay`: "new episodes available" on a Watched show (new since you finished it). */
export function newEpisodesSince(eps: EpisodeLite[], watched: Set<string>, sinceDay: string, today: string): EpisodeLite[] {
  return eps.filter((e) => e.season > 0 && e.airDate !== null && e.airDate > sinceDay && e.airDate <= today && !watched.has(epKey(e.season, e.episode)));
}

/* ───────────────────────── status follows progress ───────────────────────── */

/** TMDB's `status` for a show that will never air again. */
export const isEndedStatus = (status: string | null | undefined) => status === "Ended" || status === "Canceled";

/**
 * The shelf a show should be on after the user marked (`action: "mark"`) or unmarked episodes, or null to leave it alone.
 * Only when something actually changed (`changed`): re-marking a watched episode does nothing. The user can always override on the shelf menu.
 *  - mark → **watching** (also from Stopped and from Watched: new episodes being watched), or **watched** when the show has ended and every aired episode is watched;
 *  - unmark → a Watched show that is no longer complete goes back to **watching**; other shelves stay.
 * "Caught up" on a returning show is derived (`Progress.caughtUp`), not a shelf, and new episodes airing never downgrade Watched.
 */
export function statusAfterChange(p: { current: string | null; action: "mark" | "unmark"; changed: boolean; progress: Pick<Progress, "complete">; ended: boolean }): "watching" | "watched" | null {
  if (!p.changed) return null;
  if (p.action === "mark") {
    const next = p.ended && p.progress.complete ? "watched" : "watching";
    return next === p.current ? null : next;
  }
  return p.current === "watched" && !p.progress.complete ? "watching" : null;
}

/** The sync's version: a show on Watching that has ended and is fully watched becomes Watched. */
export function shouldAutoComplete(p: { current: string; started: boolean; ended: boolean; progress: Pick<Progress, "complete"> }): boolean {
  return p.current === "watching" && p.started && p.ended && p.progress.complete;
}

/* ───────────────────────── who wants which notification ───────────────────────── */

export const TV_NOTIFY_TYPES = ["tv_new_episodes", "tv_season_announced", "tv_season_premiere", "tv_on_your_services"] as const;
export type TvNotifyType = (typeof TV_NOTIFY_TYPES)[number];
export type NotifyMode = "all" | "seasons" | "off";

/** What each shelf alerts about when the user hasn't set a per-title mode (Stopped: nothing). */
export function shelfDefaultTypes(shelf: string | null): readonly TvNotifyType[] {
  switch (shelf) {
    case "watching":
      return ["tv_new_episodes", "tv_season_announced", "tv_season_premiere"];
    case "watched":
      return ["tv_season_announced", "tv_season_premiere"];
    case "want_to_watch":
      return ["tv_on_your_services", "tv_season_announced"];
    default:
      return [];
  }
}

/** What a per-title mode allows: `all` every type (drops included), `seasons` only announced + premiere, `off` nothing. */
export function modeTypes(mode: NotifyMode): readonly TvNotifyType[] {
  if (mode === "all") return TV_NOTIFY_TYPES;
  if (mode === "seasons") return ["tv_season_announced", "tv_season_premiere"];
  return [];
}

/**
 * Does this user want this TV notification? ALL of: the global toggle for the type is on (`globalEnabled`, default on), and the per-title
 * mode (when set) allows the type, else the shelf's default does. A global off therefore beats any per-title mode; an explicit mode beats the shelf.
 */
export function wantsTvNotification(p: { type: TvNotifyType; shelf: string | null; mode: NotifyMode | null | undefined; globalEnabled: boolean }): boolean {
  if (!p.globalEnabled) return false;
  const allowed = p.mode ? modeTypes(p.mode) : shelfDefaultTypes(p.shelf);
  return allowed.includes(p.type);
}

/* ───────────────────────── refresh cadence of the season cache ───────────────────────── */

export const AIRING_REFRESH_DAYS = 1;
export const RETURNING_REFRESH_DAYS = 3;
export const IDLE_REFRESH_DAYS = 7;
/** A season / show counts as airing when an episode comes out within this many days (past or future). */
export const AIRING_WINDOW_DAYS = 14;

/** Is a season airing: its latest episode date is within the window around today (or ahead); with no episode dated, it is announced without a date or a recent / future one. */
export function seasonIsAiring(p: { lastEpisodeDate: string | null; airDate: string | null }, today: string): boolean {
  const from = addDays(today, -AIRING_WINDOW_DAYS);
  if (p.lastEpisodeDate !== null) return p.lastEpisodeDate >= from;
  return p.airDate === null || p.airDate >= from;
}

/** How often a season's episodes are re-read: daily while airing, weekly otherwise. */
export const seasonRefreshDays = (airing: boolean) => (airing ? AIRING_REFRESH_DAYS : IDLE_REFRESH_DAYS);

/** How often a show's season LIST is re-read (new seasons announced): daily when a season is airing, every 3 days for a returning show between seasons, else weekly. */
export function listRefreshDays(p: { airing: boolean; ended: boolean }): number {
  return p.airing ? AIRING_REFRESH_DAYS : p.ended ? IDLE_REFRESH_DAYS : RETURNING_REFRESH_DAYS;
}

/** A little slack so a run slightly earlier than the day before's doesn't skip an interval. */
const SLACK_MS = 6 * 3_600_000;
export const isDue = (at: Date | null, everyDays: number, now: Date) => !at || now.getTime() - at.getTime() >= everyDays * 86_400_000 - SLACK_MS;
