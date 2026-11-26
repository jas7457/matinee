/**
 * The pure logic behind the TV tracking UI (season / episode check-offs, the show page's progress line, the notification bell): what the
 * browser keeps, the optimistic updates applied before the server answers, the "also mark earlier episodes?" prompt and the copy.
 * No I/O, client-safe, unit-tested in tv-ui.test.ts. Rules of progress itself live in tv-tracking.ts; the server shapes in tv-watch.ts.
 */
import type { ShowProgress, EpisodeView } from "./tv-watch";
import { fmtShort, todayUS } from "./format";
import type { DropKind, NotifyMode } from "./tv-tracking";

/* ───────────────────────── what the browser keeps ───────────────────────── */

export type SeasonUI = {
  season: number;
  name: string | null;
  /** Premiere day or null (TBA). */
  airDate: string | null;
  total: number;
  aired: number;
  watched: number;
  pct: number;
  complete: boolean;
  upcoming: boolean;
  /** The user's rating, quarter stars 1..20. */
  rating: number | null;
};

export type EpisodeUI = {
  season: number;
  episode: number;
  name: string | null;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
  overview: string | null;
  aired: boolean;
  watched: boolean;
};

export type TrackingData = {
  showId: number;
  ended: boolean;
  /** The user's shelf (null: signed out / not on one). */
  shelf: string | null;
  hasEpisodes: boolean;
  /** Seasons 1+, ascending, and the specials (season 0) when there are some. Specials never count in the totals. */
  seasons: SeasonUI[];
  specials: SeasonUI | null;
  aired: number;
  watched: number;
  started: boolean;
  caughtUp: boolean;
  complete: boolean;
  /** The show is on Watched but has no episode watches: shown as everything watched, until the user changes one (`materialize`). */
  assumed: boolean;
  upNext: { season: number; episode: number; name: string | null } | null;
  /** The next release day ahead (for "Caught up · next episode Fri Dec 4"). */
  nextDrop: { date: string; kind: DropKind; season: number } | null;
};

export type Tracking = { data: TrackingData; /** Episodes of the seasons the user opened (loaded lazily). */ episodes: Record<number, EpisodeUI[]> };

const toSeason = (s: ShowProgress["seasons"][number]): SeasonUI => ({ season: s.season, name: s.name, airDate: s.airDate, total: s.total, aired: s.aired, watched: s.watched, pct: s.pct, complete: s.complete, upcoming: s.upcoming, rating: s.rating });

/** The "Watched" shelf without any episode watches reads as everything watched (the backend reports 0 %). */
const allWatched = (s: SeasonUI): SeasonUI => ({ ...s, watched: s.aired, pct: s.aired ? 100 : 0, complete: s.aired > 0 });

/** Server `ShowProgress` → what the browser keeps (plain JSON: no Dates). */
export function toTrackingData(p: ShowProgress): TrackingData {
  let seasons = p.seasons.map(toSeason);
  const assumed = p.shelf === "watched" && !p.started && p.aired > 0;
  if (assumed) seasons = seasons.map(allWatched);
  const sum = (f: (s: SeasonUI) => number) => seasons.reduce((n, s) => n + f(s), 0);
  const aired = sum((s) => s.aired);
  const watched = assumed ? aired : p.watched;
  const next = p.upcomingDrops[0];
  return {
    showId: p.showId,
    ended: p.ended,
    shelf: p.shelf,
    hasEpisodes: p.hasEpisodes,
    seasons,
    specials: p.specials ? toSeason(p.specials) : null,
    aired,
    watched,
    started: assumed ? true : p.started,
    caughtUp: assumed ? true : p.caughtUp,
    complete: assumed ? true : p.complete,
    assumed,
    upNext: assumed || !p.upNext ? null : { season: p.upNext.season, episode: p.upNext.episode, name: p.upNext.name },
    nextDrop: next ? { date: next.date, kind: next.kind, season: next.season } : null,
  };
}

/** Server episode → browser episode; with `assumed` every aired one counts as watched. */
export const toEpisodeUI = (e: EpisodeView, assumed = false): EpisodeUI => ({
  season: e.season,
  episode: e.episode,
  name: e.name,
  airDate: e.airDate,
  runtime: e.runtime,
  stillPath: e.stillPath,
  overview: e.overview,
  aired: e.aired,
  watched: e.watched || (assumed && e.aired && e.season > 0),
});

/* ───────────────────────── copy ───────────────────────── */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Fri Dec 4" (the year only when it isn't this year). */
export function fmtWeekdayDate(date: string, today: string = todayUS()): string {
  const [y, m, d] = date.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${fmtShort(date, today)}`;
}

export const episodeCode = (season: number, episode: number) => `S${season} E${episode}`;

/**
 * The line on top of the Seasons section:
 * "12 of 19 episodes · Up next S2 E5 “Title”" / "Caught up · next episode Fri Dec 4" / "Finished" / "Premieres Fri Dec 4".
 * `pending` (a change is waiting for the server): the "up next" part is left out until the answer says which episode it is.
 */
export function progressHeadline(t: TrackingData, opts: { today?: string; pending?: boolean } = {}): string | null {
  const today = opts.today ?? todayUS();
  if (!t.hasEpisodes) return null;
  const n = (x: number) => `${x} ${x === 1 ? "episode" : "episodes"}`;
  const next = t.nextDrop;
  const nextText = next ? `${next.kind === "episode" || next.kind === "episodes" ? "next episode" : `Season ${next.season}`} ${fmtWeekdayDate(next.date, today)}` : null;
  if (t.aired === 0) return next ? `Premieres ${fmtWeekdayDate(next.date, today)}` : "Not aired yet";
  if (t.complete && t.ended) return "Finished";
  if (t.complete || (t.caughtUp && !t.upNext)) return nextText ? `Caught up · ${nextText}` : "Caught up";
  const count = `${t.watched} of ${n(t.aired)}`;
  if (t.upNext && !opts.pending) return `${count} · Up next ${episodeCode(t.upNext.season, t.upNext.episode)}${t.upNext.name ? ` “${t.upNext.name}”` : ""}`;
  return count;
}

/** A release day in a few words, for lists ("This week on your shows"): "S2 E5", "S2 E3–4", "Season 3 · all 10 episodes", "Season 2 Part 2 · 4 episodes", "Season 1 premiere · first 3 episodes". */
export function dropLabel(d: { season: number; kind: DropKind; first: number; last: number; count: number; part: number | null }): string {
  switch (d.kind) {
    case "episode":
      return episodeCode(d.season, d.first);
    case "episodes":
      return `S${d.season} E${d.first}–${d.last}`;
    case "premiere":
      return `Season ${d.season} premiere · first ${d.count} episodes`;
    case "part":
      return `Season ${d.season} Part ${d.part ?? 1} · ${d.count} episodes`;
    case "season":
      return `Season ${d.season} · all ${d.count} episodes`;
  }
}

/** "S3 · 4 of 10" (the library card's progress line): the season the viewer is in and how far through it. */
export const seasonProgressLine = (p: { season: number; watched: number; aired: number }) => `S${p.season} · ${p.watched} of ${p.aired}`;

/**
 * The header when there is no progress to talk about: signed out (it must not read like tracking a stranger) or nothing marked yet.
 * "2 seasons · 19 episodes · Season 3 date to be announced" / "… · Season 3 premieres Fri Dec 4" / "… · next episode Fri Dec 4";
 * signed in with nothing marked: "19 episodes · Start with S1 E1".
 */
export function introHeadline(t: TrackingData, opts: { today?: string; start?: boolean } = {}): string | null {
  const today = opts.today ?? todayUS();
  if (!t.hasEpisodes) return null;
  const total = t.seasons.reduce((n, s) => n + s.total, 0);
  const count = total > 0 ? episodeCount(total) : null;
  if (opts.start && t.upNext) return [count, `Start with ${episodeCode(t.upNext.season, t.upNext.episode)}`].filter(Boolean).join(" · ");
  const out = t.seasons.filter((s) => !s.upcoming).length; // announced seasons are named at the end, not counted
  const seasons = out ? `${out} ${out === 1 ? "season" : "seasons"}` : null;
  const ahead = t.seasons.find((s) => s.upcoming);
  const next = ahead ? `${seasonLabel(ahead.season)} ${ahead.airDate ? `premieres ${fmtWeekdayDate(ahead.airDate, today)}` : "date to be announced"}` : t.nextDrop ? `${t.nextDrop.kind === "episode" || t.nextDrop.kind === "episodes" ? "next episode" : seasonLabel(t.nextDrop.season)} ${fmtWeekdayDate(t.nextDrop.date, today)}` : null;
  return [seasons, count, next].filter(Boolean).join(" · ") || null;
}

/** "4 of 10 watched" (+ "· 3 to air" while the season is still airing); an upcoming season: "Premieres Dec 4" / "Not announced". */
export function seasonStat(s: SeasonUI, today: string = todayUS()): string {
  if (s.upcoming) return s.airDate ? `Premieres ${fmtShort(s.airDate, today)}` : "Date to be announced";
  const base = `${s.watched} of ${s.aired} watched`;
  return s.total > s.aired ? `${base} · ${s.total - s.aired} to air` : base;
}

/** "Season 2" or "Specials". */
export const seasonLabel = (season: number) => (season === 0 ? "Specials" : `Season ${season}`);

/** "5 episodes" / "1 episode". */
export const episodeCount = (n: number) => `${n} ${n === 1 ? "episode" : "episodes"}`;

/** [1,2,3,5] → "1–3, 5" */
export function rangeLabel(nums: number[]): string {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(j === i ? `${sorted[i]}` : j === i + 1 ? `${sorted[i]}, ${sorted[j]}` : `${sorted[i]}–${sorted[j]}`);
    i = j + 1;
  }
  return out.join(", ");
}

/* ───────────────────────── notifications page ───────────────────────── */

/** Where a TV notification goes: the show, on the season it is about (a drop, a premiere, an announcement); "arrived on your services" opens the show. */
export function tvNotificationHref(n: { tmdbId: number | null; type: string; payload: object }): string {
  if (!n.tmdbId) return "/tv";
  const base = `/tv/${n.tmdbId}`;
  const season = "season" in n.payload && typeof n.payload.season === "number" ? n.payload.season : 0;
  return n.type !== "tv_on_your_services" && season > 0 ? `${base}?season=${season}#seasons` : base;
}

/** "Severance: new episode, S2 E5" → ["Severance", ": new episode, S2 E5"], so the show can be set in bold like a movie title. Anything else stays whole. */
export function splitShowName(text: string, showName: string): [string, string] {
  return showName && text.startsWith(showName) ? [showName, text.slice(showName.length)] : ["", text];
}

/* ───────────────────────── "Also mark earlier episodes watched?" ───────────────────────── */

export type EarlierPrompt = { count: number; text: string };

/**
 * Checking episode `episode` of `season`: are there aired, unwatched episodes before it? The same ones the server marks with `includeEarlier`
 * (earlier seasons whole, this season's earlier numbers; specials only look at specials). Null when there are none (or nothing to ask).
 */
export function earlierPrompt(t: Tracking, season: number, episode: number): EarlierPrompt | null {
  if (season === 0) return null;
  const here = (t.episodes[season] ?? []).filter((e) => e.episode < episode && e.aired && !e.watched).map((e) => e.episode);
  const before = t.data.seasons.filter((s) => s.season < season).reduce((n, s) => n + Math.max(0, s.aired - s.watched), 0);
  const count = here.length + before;
  if (count === 0) return null;
  if (before === 0) return { count, text: here.length === 1 ? `Also mark episode ${here[0]} watched?` : `Also mark episodes ${rangeLabel(here)} watched?` };
  return { count, text: `Also mark ${count} earlier ${count === 1 ? "episode" : "episodes"} watched?` };
}

/** Every episode watch the browser knows of, specials included (the remove menu asks about clearing only when this isn't 0). */
export const watchedTotal = (d: Pick<TrackingData, "watched" | "specials" | "assumed">) => (d.assumed ? 0 : d.watched + (d.specials?.watched ?? 0));

/* ───────────────────────── optimistic updates ───────────────────────── */

const recount = (s: SeasonUI, watched: number): SeasonUI => {
  const w = Math.max(0, Math.min(s.aired, watched));
  return { ...s, watched: w, pct: s.aired ? Math.floor((w / s.aired) * 100) : 0, complete: s.aired > 0 && w === s.aired };
};

/** Totals, flags and counts after the seasons changed (upNext and nextDrop keep their last server value until it answers). */
function retotal(t: Tracking, seasons: SeasonUI[], specials: SeasonUI | null): Tracking {
  const aired = seasons.reduce((n, s) => n + s.aired, 0);
  const watched = seasons.reduce((n, s) => n + s.watched, 0);
  const complete = aired > 0 && watched === aired;
  return { ...t, data: { ...t.data, seasons, specials, aired, watched, started: watched > 0 || t.data.started, complete, caughtUp: complete ? true : t.data.caughtUp, upNext: complete ? null : t.data.upNext } };
}

/** Mark / unmark one episode (and, marking with `includeEarlier`, every aired one before it: earlier seasons whole). Pure; unknown or unaired episodes change nothing. */
export function applyEpisode(t: Tracking, op: { season: number; episode: number; watched: boolean; includeEarlier?: boolean }): Tracking {
  const list = t.episodes[op.season];
  const target = list?.find((e) => e.episode === op.episode);
  if (!target || (op.watched && !target.aired) || (!op.includeEarlier && target.watched === op.watched)) return t;
  const hit = (e: EpisodeUI) => {
    if (e.season === op.season && e.episode === op.episode) return true;
    if (!op.watched || !op.includeEarlier || !e.aired) return false;
    return op.season > 0 && e.season > 0 && (e.season < op.season || (e.season === op.season && e.episode < op.episode));
  };
  const episodes: Record<number, EpisodeUI[]> = {};
  const delta = new Map<number, number>();
  for (const [s, eps] of Object.entries(t.episodes)) {
    episodes[Number(s)] = eps.map((e) => {
      if (!hit(e) || e.watched === op.watched) return e;
      if (e.season === 0 || e.aired) delta.set(e.season, (delta.get(e.season) ?? 0) + (op.watched ? 1 : -1));
      return { ...e, watched: op.watched };
    });
  }
  let seasons = t.data.seasons;
  let specials = t.data.specials;
  if (op.watched && op.includeEarlier && op.season > 0) {
    // Earlier seasons we haven't opened: every aired episode of them.
    seasons = seasons.map((s) => (s.season < op.season && !t.episodes[s.season] ? recount(s, s.aired) : s));
  }
  seasons = seasons.map((s) => (delta.has(s.season) ? recount(s, s.watched + delta.get(s.season)!) : s));
  if (specials && delta.has(0)) specials = recount(specials, specials.watched + delta.get(0)!);
  return retotal({ ...t, episodes }, seasons, specials);
}

/** Mark every aired episode of a season (or clear it). */
export function applySeason(t: Tracking, op: { season: number; watched: boolean }): Tracking {
  const episodes = t.episodes[op.season] ? { ...t.episodes, [op.season]: t.episodes[op.season].map((e) => (op.watched ? (e.aired ? { ...e, watched: true } : e) : { ...e, watched: false })) } : t.episodes;
  const set = (s: SeasonUI): SeasonUI => (s.season === op.season ? recount(s, op.watched ? s.aired : 0) : s);
  return retotal({ ...t, episodes }, t.data.seasons.map(set), t.data.specials ? set(t.data.specials) : null);
}

export function applyRating(t: Tracking, season: number, rating: number | null): Tracking {
  const set = (s: SeasonUI): SeasonUI => (s.season === season ? { ...s, rating } : s);
  return { ...t, data: { ...t.data, seasons: t.data.seasons.map(set), specials: t.data.specials ? set(t.data.specials) : null } };
}

/** The server's answer replaces the numbers (episode flags of the opened seasons are kept: they were updated optimistically). */
export function reconcile(t: Tracking, server: TrackingData): Tracking {
  return { ...t, data: server };
}

/* ───────────────────────── the notification bell ───────────────────────── */

export const NOTIFY_MODES: { mode: NotifyMode; label: string; hint: string }[] = [
  { mode: "all", label: "Every release", hint: "A new episode, season or part: one alert per release day." },
  { mode: "seasons", label: "New seasons only", hint: "A season is announced or premieres." },
  { mode: "off", label: "Off", hint: "No alerts for this show." },
];

const SHELF_WORD: Record<string, string> = { want_to_watch: "Want to watch", watching: "Watching", watched: "Watched", stopped: "Stopped watching" };

/**
 * What a show does without a per-show choice, by shelf (mirrors `shelfDefaultTypes`): Watching = every release, Watched / Want to watch = new seasons
 * (Want to watch also says when it reaches your services), Stopped / no shelf = nothing.
 */
export function shelfNotifyDefault(shelf: string | null): { mode: NotifyMode; label: string; extra: string | null } {
  const label = shelf ? (SHELF_WORD[shelf] ?? shelf) : "no shelf";
  const mode: NotifyMode = shelf === "watching" ? "all" : shelf === "watched" || shelf === "want_to_watch" ? "seasons" : "off";
  return { mode, label, extra: shelf === "want_to_watch" ? "Also when it arrives on your services." : null };
}

/** The mode in force: the user's own choice, else the shelf's default. */
export const effectiveNotifyMode = (mode: NotifyMode | null, shelf: string | null): NotifyMode => mode ?? shelfNotifyDefault(shelf).mode;

/* ───────────────────────── pending actions through sign-in ───────────────────────── */

/** `?do=ep.2.5` (mark S2 E5), `season.2` (mark season 2), `rate-season.2.16`, `notify.seasons`: finished after sign-in (the existing `do` pattern). */
const PENDING = /^(ep|season|rate-season|notify)\.([a-z0-9]{1,8})(?:\.(\d{1,5}))?$/;
export type PendingTv = { verb: "ep"; season: number; episode: number } | { verb: "season"; season: number } | { verb: "rate-season"; season: number; rating: number } | { verb: "notify"; mode: NotifyMode | "default" };

export function parsePendingTv(raw: string | null | undefined): PendingTv | null {
  const m = PENDING.exec(raw ?? "");
  if (!m) return null;
  const [, verb, a, b] = m;
  if (verb === "notify") return b === undefined && (a === "all" || a === "seasons" || a === "off" || a === "default") ? { verb, mode: a } : null;
  if (!/^\d+$/.test(a)) return null;
  const season = Number(a);
  if (verb === "season") return b === undefined ? { verb, season } : null;
  if (b === undefined) return null;
  if (verb === "ep") return { verb, season, episode: Number(b) };
  const rating = Number(b);
  return rating >= 1 && rating <= 20 ? { verb: "rate-season", season, rating } : null;
}
