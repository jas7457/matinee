/**
 * TV tracking: what a user has watched (episodes, seasons), season ratings, progress and the lists built from it ("Continue watching",
 * the schedule). Server-side and session-free: every function takes the acting `userId` (the server actions pass the SESSION user, never
 * input) and scopes every statement to it. Rules (pure, tested): tv-tracking.ts. Cache of seasons / episodes: src/sync/tv-seasons.ts.
 * No `server-only` import: tests and jobs use it too.
 */
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { getShowSeasons, readShowSeasons, type EpisodeRow, type SeasonRow, type ShowSeasonsData } from "../sync/tv-seasons";
import { seasonImdbAverage } from "./episode-ratings";
import { todayUS, usDay } from "./format";
import { disabledTypes } from "./notification-prefs";
import {
  computeProgress,
  epKey,
  isAired,
  isEndedStatus,
  newEpisodesSince,
  showDrops,
  statusAfterChange,
  TV_NOTIFY_TYPES,
  wantsTvNotification,
  type Drop,
  type NotifyMode,
  type SeasonProgress,
  type TvNotifyType,
} from "./tv-tracking";
import { markEpisodeInput, markSeasonInput, rateSeasonInput } from "./tv-validation";

const { shows, userTitles, userEpisodeWatches, userSeasonRatings, titleNotify } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** A problem the user can read (unknown episode, not aired yet …). Server actions turn it into `{ ok: false, error }`. */
export class TvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TvError";
  }
}

type Deps = {
  now?: Date;
  /** Fills / reads the season cache (default `getShowSeasons`, which may call TMDB); tests inject their own. */
  getSeasons?: (db: Db, showId: number) => Promise<ShowSeasonsData>;
};
const defaultSeasons = (db: Db, showId: number) => getShowSeasons(db as never, showId, { tracked: true });

/* ───────────────────────── marking ───────────────────────── */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The shelf after the change: inserts the user's row when there is none (marking a show you don't have yet puts it on Watching). Returns the shelf. */
async function applyShelf(tx: Tx, userId: string, showId: number, next: "watching" | "watched", now: Date): Promise<string> {
  const [row] = await tx.select({ status: userTitles.status }).from(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, showId)));
  if (!row) {
    await tx
      .insert(userTitles)
      .values({ userId, mediaType: "tv", tmdbId: showId, status: next, addedAt: now, statusChangedAt: now, watchedAt: next === "watched" ? now : null, availableAtAdd: true })
      .onConflictDoNothing();
    return next;
  }
  if (row.status !== next) {
    await tx
      .update(userTitles)
      .set({ status: next, statusChangedAt: now, watchedAt: next === "watched" ? now : null, updatedAt: now })
      .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, showId)));
  }
  return next;
}

export type MarkResult = {
  /** Watches added (mark) or removed (unmark). 0 = it was already so. */
  changed: number;
  /** The show's shelf now (null: not on a shelf, e.g. unmarking something on a show you never tracked). */
  shelf: string | null;
  /** The shelf moved because of this (watching / watched). */
  shelfChanged: boolean;
};

async function currentShelf(db: Db | Tx, userId: string, showId: number): Promise<string | null> {
  const [r] = await db.select({ status: userTitles.status }).from(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, showId)));
  return r?.status ?? null;
}

/** After watches changed: recompute progress from the stored watches and move the shelf if the rules say so. Specials never count. */
async function followProgress(tx: Tx, userId: string, showId: number, data: ShowSeasonsData, showStatus: string | null, action: "mark" | "unmark", changed: boolean, now: Date): Promise<{ shelf: string | null; shelfChanged: boolean }> {
  const before = await currentShelf(tx, userId, showId);
  if (!changed) return { shelf: before, shelfChanged: false };
  const rows = await tx.select({ s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, showId)));
  const progress = computeProgress(data.episodes.map(lite), new Set(rows.map((r) => epKey(r.s, r.e))), todayUS(now));
  const next = statusAfterChange({ current: before, action, changed, progress, ended: isEndedStatus(showStatus) });
  if (!next) return { shelf: before, shelfChanged: false };
  return { shelf: await applyShelf(tx, userId, showId, next, now), shelfChanged: next !== before };
}

const lite = (e: EpisodeRow) => ({ season: e.seasonNumber, episode: e.episodeNumber, airDate: e.airDate });
const showStatusOf = async (db: Db, showId: number) => (await db.select({ status: shows.status }).from(shows).where(eq(shows.tmdbId, showId)))[0]?.status ?? null;

/**
 * Mark an episode watched (`watched: true`) or not. Only aired episodes can be marked. `includeEarlier` also marks every earlier aired
 * episode (earlier seasons too; specials only mark specials). Unmarking removes just that episode. Marking puts the show on **Watching**
 * (or **Watched** when it has ended and everything aired is watched), also from Stopped; the user can still change the shelf afterwards.
 */
export async function markEpisode(db: Db, userId: string, raw: unknown, deps: Deps = {}): Promise<MarkResult> {
  const input = markEpisodeInput.parse(raw);
  const now = deps.now ?? new Date();
  const today = todayUS(now);
  const data = await (deps.getSeasons ?? defaultSeasons)(db, input.showId);
  const status = await showStatusOf(db, input.showId);
  const target = data.episodes.find((e) => e.seasonNumber === input.season && e.episodeNumber === input.episode);

  if (!input.watched) {
    // Unmarking needs no cache entry (it also cleans up a watch of an episode TMDB has since renumbered).
    return db.transaction(async (tx) => {
      const removed = await tx
        .delete(userEpisodeWatches)
        .where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, input.showId), eq(userEpisodeWatches.seasonNumber, input.season), eq(userEpisodeWatches.episodeNumber, input.episode)))
        .returning({ e: userEpisodeWatches.episodeNumber });
      const r = input.season === 0 ? { shelf: await currentShelf(tx, userId, input.showId), shelfChanged: false } : await followProgress(tx, userId, input.showId, data, status, "unmark", removed.length > 0, now);
      return { changed: removed.length, ...r };
    });
  }

  if (!target) throw new TvError("We couldn’t find that episode.");
  if (!isAired(target, today)) throw new TvError("That episode hasn’t aired yet.");
  const targets = input.includeEarlier
    ? data.episodes.filter((e) => isAired(e, today) && (input.season === 0 ? e.seasonNumber === 0 : e.seasonNumber > 0) && (e.seasonNumber < input.season || (e.seasonNumber === input.season && e.episodeNumber <= input.episode)))
    : [target];
  return db.transaction(async (tx) => {
    const added = await insertWatches(tx, userId, input.showId, targets, now);
    const r = input.season === 0 ? { shelf: await currentShelf(tx, userId, input.showId), shelfChanged: false } : await followProgress(tx, userId, input.showId, data, status, "mark", added > 0, now);
    return { changed: added, ...r };
  });
}

async function insertWatches(tx: Tx, userId: string, showId: number, eps: EpisodeRow[], now: Date): Promise<number> {
  let added = 0;
  for (let i = 0; i < eps.length; i += 500) {
    const rows = await tx
      .insert(userEpisodeWatches)
      .values(eps.slice(i, i + 500).map((e) => ({ userId, showId, seasonNumber: e.seasonNumber, episodeNumber: e.episodeNumber, watchedAt: now })))
      .onConflictDoNothing()
      .returning({ e: userEpisodeWatches.episodeNumber });
    added += rows.length;
  }
  return added;
}

/** Mark every aired episode of a season watched, or clear the season's watches (all of them, aired or not). Same shelf rules as `markEpisode`. */
export async function markSeason(db: Db, userId: string, raw: unknown, deps: Deps = {}): Promise<MarkResult> {
  const input = markSeasonInput.parse(raw);
  const now = deps.now ?? new Date();
  const today = todayUS(now);
  const data = await (deps.getSeasons ?? defaultSeasons)(db, input.showId);
  const status = await showStatusOf(db, input.showId);
  const eps = data.episodes.filter((e) => e.seasonNumber === input.season);

  if (!input.watched) {
    return db.transaction(async (tx) => {
      const removed = await tx
        .delete(userEpisodeWatches)
        .where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, input.showId), eq(userEpisodeWatches.seasonNumber, input.season)))
        .returning({ e: userEpisodeWatches.episodeNumber });
      const r = input.season === 0 ? { shelf: await currentShelf(tx, userId, input.showId), shelfChanged: false } : await followProgress(tx, userId, input.showId, data, status, "unmark", removed.length > 0, now);
      return { changed: removed.length, ...r };
    });
  }
  if (!eps.length) throw new TvError("We couldn’t find that season.");
  const aired = eps.filter((e) => isAired(e, today));
  if (!aired.length) throw new TvError("Nothing in that season has aired yet.");
  return db.transaction(async (tx) => {
    const added = await insertWatches(tx, userId, input.showId, aired, now);
    const r = input.season === 0 ? { shelf: await currentShelf(tx, userId, input.showId), shelfChanged: false } : await followProgress(tx, userId, input.showId, data, status, "mark", added > 0, now);
    return { changed: added, ...r };
  });
}

/** Rate a season (quarter stars 1..20) or clear it (null). Only seasons with an aired episode can be rated. Does not move the show's shelf. */
export async function rateSeason(db: Db, userId: string, raw: unknown, deps: Deps = {}): Promise<{ rating: number | null }> {
  const input = rateSeasonInput.parse(raw);
  const now = deps.now ?? new Date();
  const where = and(eq(userSeasonRatings.userId, userId), eq(userSeasonRatings.showId, input.showId), eq(userSeasonRatings.seasonNumber, input.season));
  if (input.rating === null) {
    await db.delete(userSeasonRatings).where(where);
    return { rating: null };
  }
  const data = await (deps.getSeasons ?? defaultSeasons)(db, input.showId);
  const today = todayUS(now);
  const season = data.seasons.find((s) => s.seasonNumber === input.season);
  const hasAired = data.episodes.some((e) => e.seasonNumber === input.season && isAired(e, today)) || (!!season && !data.episodes.some((e) => e.seasonNumber === input.season) && !!season.airDate && season.airDate <= today);
  if (!season || !hasAired) throw new TvError("That season hasn’t aired yet.");
  await db
    .insert(userSeasonRatings)
    .values({ userId, showId: input.showId, seasonNumber: input.season, rating: input.rating, ratedAt: now })
    .onConflictDoUpdate({ target: [userSeasonRatings.userId, userSeasonRatings.showId, userSeasonRatings.seasonNumber], set: { rating: input.rating, ratedAt: now } });
  return { rating: input.rating };
}

/* ───────────────────────── progress ───────────────────────── */

export type EpisodeView = {
  season: number;
  episode: number;
  name: string | null;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
  overview: string | null;
  aired: boolean;
  watched: boolean;
  watchedAt: Date | null;
  /** IMDb's rating of the episode (OMDb, filled by the sync) and its IMDb id; null = unrated / unknown. */
  imdbRating: number | null;
  imdbId: string | null;
};

export type SeasonView = SeasonProgress & {
  name: string | null;
  /** Premiere day ("YYYY-MM-DD") or null when none is announced. */
  airDate: string | null;
  posterPath: string | null;
  /** Nothing of it has aired yet (announced, or no date). */
  upcoming: boolean;
  /** The user's rating, quarter stars 1..20. */
  rating: number | null;
  /** IMDb's average of the season's rated episodes (one decimal); null unless at least half of the aired episodes are rated. */
  imdbAvg: number | null;
};

export type ShowProgress = {
  showId: number;
  /** TMDB's status of the show ("Returning Series", "Ended" …) and whether it will not air again. */
  showStatus: string | null;
  ended: boolean;
  /** The user's shelf (want_to_watch / watching / watched / stopped) or null. */
  shelf: string | null;
  /** False when no episodes are cached yet (call `getShowSeasons` first, or pass `ensure: true`). */
  hasEpisodes: boolean;
  /** Seasons 1+, ascending, and the specials (season 0) when the show has them. Specials never count in the totals. */
  seasons: SeasonView[];
  specials: SeasonView | null;
  /** Totals over aired real episodes. */
  aired: number;
  watched: number;
  pct: number;
  started: boolean;
  /** The latest aired episode is watched ("caught up", derived: not a shelf). */
  caughtUp: boolean;
  /** Every aired episode is watched. */
  complete: boolean;
  /** The next unwatched aired episode after the furthest watched ("Up next"); null when caught up or nothing has aired. */
  upNext: EpisodeView | null;
  /** Aired episodes after the furthest one watched. */
  behind: number;
  /** On a Watched show: episodes that aired after it was finished and aren't watched ("new episodes available"). */
  newEpisodes: number;
  lastWatchedAt: Date | null;
  /** Release days still ahead (labelled: "Season 2 Part 2 · 4 episodes" …), soonest first, at most 12. */
  upcomingDrops: Drop[];
  /** The shelf the rules would put it on (null = nothing to suggest): offers "Move to Watched?" and the like. */
  suggestedShelf: "watching" | "watched" | null;
  notify: {
    /** The user's per-title override (null = the shelf's default). */
    mode: NotifyMode | null;
    /** What this show will alert about now: shelf default or mode, minus types switched off globally. */
    effective: TvNotifyType[];
  };
};

const view = (e: EpisodeRow, today: string, watched: Map<string, Date>, hideRatings = false): EpisodeView => ({
  season: e.seasonNumber,
  episode: e.episodeNumber,
  name: e.name,
  airDate: e.airDate,
  runtime: e.runtime,
  stillPath: e.stillPath,
  overview: e.overview,
  aired: isAired(e, today),
  watched: watched.has(epKey(e.seasonNumber, e.episodeNumber)),
  watchedAt: watched.get(epKey(e.seasonNumber, e.episodeNumber)) ?? null,
  // "Hide ratings": IMDb's episode rating (and the link to its page) never leave the server.
  imdbRating: hideRatings ? null : (e.imdbRating ?? null),
  imdbId: hideRatings ? null : (e.imdbId ?? null),
});

/**
 * The user's progress through one show. Reads what is cached (`ensure: true` fills / refreshes it from TMDB first, the way a show page does).
 * A show shelved as Watched without any episode watches reports 0 % watched: the page may treat that as "everything watched".
 */
export async function getShowProgress(db: Db, userId: string, showId: number, opts: { ensure?: boolean; now?: Date; /** "Hide ratings": no IMDb episode ratings and no season averages. */ hideRatings?: boolean } = {}): Promise<ShowProgress> {
  const hide = opts.hideRatings === true;
  const now = opts.now ?? new Date();
  const today = todayUS(now);
  const data = opts.ensure ? await getShowSeasons(db as never, showId) : await readShowSeasons(db as never, showId);
  const [show] = await db.select({ status: shows.status }).from(shows).where(eq(shows.tmdbId, showId));
  const [ut] = await db.select({ status: userTitles.status, watchedAt: userTitles.watchedAt, changedAt: userTitles.statusChangedAt }).from(userTitles).where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, showId)));
  const [watches, ratings, [mode], off] = await Promise.all([
    db.select({ s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber, at: userEpisodeWatches.watchedAt }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, showId))),
    db.select({ s: userSeasonRatings.seasonNumber, r: userSeasonRatings.rating }).from(userSeasonRatings).where(and(eq(userSeasonRatings.userId, userId), eq(userSeasonRatings.showId, showId))),
    db.select({ m: titleNotify.mode }).from(titleNotify).where(and(eq(titleNotify.userId, userId), eq(titleNotify.mediaType, "tv"), eq(titleNotify.tmdbId, showId))),
    disabledTypes(db, [userId]),
  ]);
  const watchedAt = new Map(watches.map((w) => [epKey(w.s, w.e), w.at]));
  const watchedKeys = new Set(watchedAt.keys());
  const eps = data.episodes.map(lite);
  const p = computeProgress(eps, watchedKeys, today);
  const rating = new Map(ratings.map((r) => [r.s, r.r]));
  const episodesBySeason = new Map<number, EpisodeRow[]>();
  for (const e of data.episodes) episodesBySeason.set(e.seasonNumber, [...(episodesBySeason.get(e.seasonNumber) ?? []), e]);
  const seasonRows = new Map<number, SeasonRow>(data.seasons.map((s) => [s.seasonNumber, s]));
  const seasonView = (n: number, stats: SeasonProgress | undefined): SeasonView => {
    const row = seasonRows.get(n);
    const base: SeasonProgress = stats ?? { season: n, total: row?.episodeCount ?? 0, aired: 0, watched: 0, pct: 0, complete: false };
    return { ...base, name: row?.name ?? null, airDate: row?.airDate ?? null, posterPath: row?.posterPath ?? null, upcoming: base.aired === 0, rating: rating.get(n) ?? null, imdbAvg: hide ? null : seasonImdbAverage(episodesBySeason.get(n) ?? [], today) };
  };
  const seasonNumbers = [...new Set([...seasonRows.keys(), ...p.seasons.map((s) => s.season)])].filter((n) => n > 0).sort((a, b) => a - b);
  const statsBy = new Map(p.seasons.map((s) => [s.season, s]));
  const ended = isEndedStatus(show?.status);
  const shelf: string | null = ut?.status ?? null; // widened: Ayla's "stopped" shelf joins the Shelf type with her change
  const declared = Object.fromEntries(data.seasons.map((s) => [s.seasonNumber, s.episodeCount]));
  const nextEp = p.upNext ? data.episodes.find((e) => e.seasonNumber === p.upNext!.season && e.episodeNumber === p.upNext!.episode) : undefined;
  const sinceDay = shelf === "watched" ? usDay(ut?.watchedAt ?? ut!.changedAt) : null;
  const lastWatchedAt = watches.reduce<Date | null>((m, w) => (!m || w.at > m ? w.at : m), null);
  const suggested =
    p.started && p.complete && ended && (shelf === null || shelf === "want_to_watch" || shelf === "watching")
      ? "watched"
      : p.started && (shelf === null || shelf === "want_to_watch" || shelf === "stopped")
        ? "watching"
        : null;
  const offTypes = off.get(userId) ?? new Set<string>();
  return {
    showId,
    showStatus: show?.status ?? null,
    ended,
    shelf,
    hasEpisodes: data.episodes.length > 0,
    seasons: seasonNumbers.map((n) => seasonView(n, statsBy.get(n))),
    specials: p.specials || seasonRows.has(0) ? seasonView(0, p.specials ?? undefined) : null,
    aired: p.aired,
    watched: p.watched,
    pct: p.pct,
    started: p.started,
    caughtUp: p.caughtUp,
    complete: p.complete,
    upNext: nextEp ? view(nextEp, today, new Map(watches.map((w) => [epKey(w.s, w.e), w.at])), hide) : null,
    behind: p.behind,
    newEpisodes: sinceDay ? newEpisodesSince(eps, watchedKeys, sinceDay, today).length : 0,
    lastWatchedAt,
    upcomingDrops: showDrops(eps, declared).filter((d) => d.date > today).slice(0, 12),
    suggestedShelf: suggested,
    notify: {
      mode: mode?.m ?? null,
      effective: shelf ? TV_NOTIFY_TYPES.filter((type) => wantsTvNotification({ type, shelf, mode: mode?.m ?? null, globalEnabled: !offTypes.has(type) })) : [],
    },
  };
}

/** One season's episodes with the user's watched flags (read from the cache; call `getShowSeasons` first on a page). */
export async function getSeasonEpisodes(db: Db, userId: string, showId: number, season: number, now = new Date(), opts: { hideRatings?: boolean } = {}): Promise<EpisodeView[]> {
  const today = todayUS(now);
  const [eps, watches] = await Promise.all([
    db.select().from(schema.showEpisodes).where(and(eq(schema.showEpisodes.showId, showId), eq(schema.showEpisodes.seasonNumber, season))).orderBy(asc(schema.showEpisodes.episodeNumber)),
    db.select({ s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber, at: userEpisodeWatches.watchedAt }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, showId), eq(userEpisodeWatches.seasonNumber, season))),
  ]);
  const by = new Map(watches.map((w) => [epKey(w.s, w.e), w.at]));
  return eps.map((e) => view(e, today, by, opts.hideRatings === true));
}

/* ───────────────────────── lists built from it ───────────────────────── */

export type UpNextItem = {
  showId: number;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
  /** The next episode to watch. */
  episode: { season: number; episode: number; name: string | null; airDate: string | null; runtime: number | null; stillPath: string | null };
  /** Aired episodes waiting after the furthest watched (1 = just this one). */
  behind: number;
  started: boolean;
  /** Latest watch, else when the show moved to Watching. */
  lastActivityAt: Date;
};

/**
 * "Continue watching": the user's shows on **Watching** that have an aired episode waiting (cached episodes only), most recent activity first.
 * Shows whose episodes aren't cached yet are left out until the sync (or a page view) fills them.
 */
export async function getUpNext(db: Db, userId: string, limit = 20, now = new Date()): Promise<UpNextItem[]> {
  const today = todayUS(now);
  const mine = await db
    .select({ id: userTitles.tmdbId, changedAt: userTitles.statusChangedAt, name: shows.name, posterPath: shows.posterPath, backdropPath: shows.backdropPath })
    .from(userTitles)
    .innerJoin(shows, eq(shows.tmdbId, userTitles.tmdbId))
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), eq(userTitles.status, "watching")))
    .limit(500);
  if (!mine.length) return [];
  const ids = mine.map((m) => m.id);
  const [eps, watches] = await Promise.all([
    db.select().from(schema.showEpisodes).where(and(inArray(schema.showEpisodes.showId, ids), sql`${schema.showEpisodes.seasonNumber} > 0`, lte(schema.showEpisodes.airDate, today))),
    db.select({ show: userEpisodeWatches.showId, s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber, at: userEpisodeWatches.watchedAt }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), inArray(userEpisodeWatches.showId, ids))),
  ]);
  const epsBy = Map.groupBy(eps, (e) => e.showId);
  const watchBy = Map.groupBy(watches, (w) => w.show);
  const items: UpNextItem[] = [];
  for (const m of mine) {
    const list = epsBy.get(m.id);
    if (!list) continue;
    const w = watchBy.get(m.id) ?? [];
    const p = computeProgress(list.map(lite), new Set(w.map((x) => epKey(x.s, x.e))), today);
    if (!p.upNext) continue;
    const e = list.find((x) => x.seasonNumber === p.upNext!.season && x.episodeNumber === p.upNext!.episode)!;
    const last = w.reduce<Date | null>((mx, x) => (!mx || x.at > mx ? x.at : mx), null);
    items.push({
      showId: m.id,
      name: m.name,
      posterPath: m.posterPath,
      backdropPath: m.backdropPath,
      episode: { season: e.seasonNumber, episode: e.episodeNumber, name: e.name, airDate: e.airDate, runtime: e.runtime, stillPath: e.stillPath },
      behind: p.behind,
      started: p.started,
      lastActivityAt: last && last > m.changedAt ? last : m.changedAt,
    });
  }
  return items.sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime() || a.name.localeCompare(b.name)).slice(0, Math.max(1, Math.min(50, limit)));
}

export type ScheduleItem = Drop & {
  showId: number;
  showName: string;
  posterPath: string | null;
  /** The user's shelf for the show. */
  shelf: string;
  /** The user already watched every episode of the day. */
  watched: boolean;
};

/**
 * Release days of the user's shows (Want to watch, Watching, Watched; not Stopped) from `from` to `to` ("YYYY-MM-DD", inclusive), soonest first:
 * "this week on your shows". Drops are labelled against the whole season, so "Part 2" is right even when Part 1 is outside the range.
 */
export async function getTvSchedule(db: Db, userId: string, from: string, to: string): Promise<ScheduleItem[]> {
  const E = schema.showEpisodes;
  const mine = await db
    .select({ id: userTitles.tmdbId, shelf: userTitles.status, name: shows.name, posterPath: shows.posterPath })
    .from(userTitles)
    .innerJoin(shows, eq(shows.tmdbId, userTitles.tmdbId))
    .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, "tv"), inArray(userTitles.status, ["want_to_watch", "watching", "watched"])))
    .limit(1000);
  if (!mine.length) return [];
  const ids = mine.map((m) => m.id);
  // Whole seasons that have an episode in the range (for the labels).
  const eps = await db
    .select()
    .from(E)
    .where(
      and(
        inArray(E.showId, ids),
        sql`${E.seasonNumber} > 0`,
        sql`exists (select 1 from show_episodes x where x.show_id = ${E.showId} and x.season_number = ${E.seasonNumber} and x.air_date >= ${from} and x.air_date <= ${to})`,
      ),
    );
  if (!eps.length) return [];
  const seasons = await db.select({ showId: schema.showSeasons.showId, n: schema.showSeasons.seasonNumber, count: schema.showSeasons.episodeCount }).from(schema.showSeasons).where(inArray(schema.showSeasons.showId, ids));
  const watches = await db.select({ show: userEpisodeWatches.showId, s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), inArray(userEpisodeWatches.showId, ids)));
  const done = new Set(watches.map((w) => `${w.show}|${epKey(w.s, w.e)}`));
  const byShow = Map.groupBy(eps, (e) => e.showId);
  const out: ScheduleItem[] = [];
  for (const m of mine) {
    const list = byShow.get(m.id);
    if (!list) continue;
    const declared = Object.fromEntries(seasons.filter((s) => s.showId === m.id).map((s) => [s.n, s.count]));
    for (const d of showDrops(list.map(lite), declared)) {
      if (d.date < from || d.date > to) continue;
      out.push({ ...d, showId: m.id, showName: m.name, posterPath: m.posterPath, shelf: m.shelf, watched: d.episodes.every((e) => done.has(`${m.id}|${epKey(d.season, e)}`)) });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? a.showName.localeCompare(b.showName) : a.date < b.date ? -1 : 1));
}

// Re-exported so the UI imports tracking from one place.
export { getNotificationSettings } from "./notification-prefs";

/* ───────────────────────── per-title notification mode ───────────────────────── */

/** Most per-show overrides one user may keep (they are bounded by real shows, this just caps a script). */
export const TITLE_NOTIFY_MAX = 1000;
