/**
 * Seasons and episodes of shows (`show_seasons`, `show_episodes`): a lazily filled cache of TMDB's `/tv/{id}/season/{n}`.
 *
 * Who gets them: shows somebody tracks (a TV row in `user_titles`, an episode watch, a season rating) are filled and kept current by the
 * sync (`runTvTrackingSync` in tv-notify.ts); any other show is filled when its page asks (`getShowSeasons`), within a daily budget, and
 * dropped again after 45 idle days (`pruneSeasonCache`), so the database only holds episodes people care about.
 *
 * One TMDB request reads a show's season LIST and up to 20 seasons' episodes (`append_to_response=season/N`, see `tmdb.getTvSeasons`).
 * Refresh cadence (tv-tracking.ts): an airing season's episodes daily, others weekly; the season list daily while something airs, every
 * 3 days for a returning show between seasons, weekly for an ended one.
 */
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { showEpisodes, shows, showSeasons, titleNotify, userEpisodeWatches, userSeasonRatings, userTitles } from "../db/schema";
import { todayUS } from "../lib/format";
import * as tmdb from "../lib/tmdb";
import { isDue, isEndedStatus, listRefreshDays, seasonIsAiring, seasonRefreshDays } from "../lib/tv-tracking";
import { bumpDailyCounter } from "./ondemand";
import type { SyncDb } from "./run";

export type SeasonRow = typeof showSeasons.$inferSelect;
export type EpisodeRow = typeof showEpisodes.$inferSelect;
export interface ShowSeasonsData {
  /** Season 0 (specials) first when present, then 1, 2, …; empty when TMDB has none or the show isn't known. */
  seasons: SeasonRow[];
  /** Ordered by season, episode. */
  episodes: EpisodeRow[];
}
export type RefreshResult = "fetched" | "fresh" | "missing" | "budget";

/** Shows a page view may fill (first fetch of seasons for a show nobody tracks) per UTC day, all visitors together. */
export const SEASONS_VIEW_DAILY_BUDGET = 300;
/** Cached seasons of an untracked show are dropped after this many days without a refresh. */
export const SEASONS_IDLE_DAYS = 45;
const EPISODE_OVERVIEW_MAX = 500;

type FetchSeasons = typeof tmdb.getTvSeasons;
const iso = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** The shows someone tracks: a TV shelf row, an episode watch, a season rating, or a notification choice (Every release / New seasons only: works without a shelf). */
export async function trackedShowIds(db: SyncDb): Promise<number[]> {
  const rows = await db
    .select({ id: userTitles.tmdbId })
    .from(userTitles)
    .where(eq(userTitles.mediaType, "tv"))
    .union(db.select({ id: userEpisodeWatches.showId }).from(userEpisodeWatches))
    .union(db.select({ id: userSeasonRatings.showId }).from(userSeasonRatings))
    .union(db.select({ id: titleNotify.tmdbId }).from(titleNotify).where(and(eq(titleNotify.mediaType, "tv"), inArray(titleNotify.mode, ["all", "seasons"]))));
  return rows.map((r) => r.id);
}

async function isTracked(db: SyncDb, showId: number): Promise<boolean> {
  const [a] = await db.select({ x: sql<number>`1` }).from(userTitles).where(and(eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, showId))).limit(1);
  if (a) return true;
  const [b] = await db.select({ x: sql<number>`1` }).from(userEpisodeWatches).where(eq(userEpisodeWatches.showId, showId)).limit(1);
  if (b) return true;
  const [c] = await db.select({ x: sql<number>`1` }).from(titleNotify).where(and(eq(titleNotify.mediaType, "tv"), eq(titleNotify.tmdbId, showId), inArray(titleNotify.mode, ["all", "seasons"]))).limit(1);
  return !!c;
}

/** Per season: the latest episode date and how many episodes are stored. */
async function episodeSummary(db: SyncDb, showId: number) {
  const rows = await db
    .select({ season: showEpisodes.seasonNumber, last: sql<string | null>`max(${showEpisodes.airDate})::text`, n: sql<number>`count(*)::int` })
    .from(showEpisodes)
    .where(eq(showEpisodes.showId, showId))
    .groupBy(showEpisodes.seasonNumber);
  return new Map(rows.map((r) => [r.season, r]));
}

/** What a refresh would do for a show right now: nothing, or the existing seasons whose episodes are due. Pure given the rows. */
export function planRefresh(p: { status: string | null; seasons: Pick<SeasonRow, "seasonNumber" | "airDate" | "checkedAt" | "fetchedAt">[]; last: Map<number, string | null>; today: string; now: Date }): { listDue: boolean; dueSeasons: number[] } {
  if (!p.seasons.length) return { listDue: true, dueSeasons: [] };
  const airing = p.seasons.map((s) => ({ s, airing: s.seasonNumber > 0 && seasonIsAiring({ lastEpisodeDate: p.last.get(s.seasonNumber) ?? null, airDate: s.airDate }, p.today) }));
  const dueSeasons = airing.filter(({ s, airing: a }) => isDue(s.fetchedAt, seasonRefreshDays(a), p.now)).map(({ s }) => s.seasonNumber);
  const checked = p.seasons.reduce<Date>((min, s) => (s.checkedAt < min ? s.checkedAt : min), p.seasons[0].checkedAt);
  const listDue = isDue(checked, listRefreshDays({ airing: airing.some((a) => a.airing), ended: isEndedStatus(p.status) }), p.now);
  return { listDue, dueSeasons };
}

/**
 * Read the show's seasons from TMDB when they are missing or due and store them. `force` ignores the cadence. "missing": the show isn't in
 * `shows` (nothing to attach seasons to) or TMDB doesn't know it. Errors other than a 404 are thrown (callers decide; pages fall back to what is stored).
 */
export async function refreshShowSeasons(db: SyncDb, showId: number, opts: { now?: Date; force?: boolean; fetch?: FetchSeasons } = {}): Promise<RefreshResult> {
  const now = opts.now ?? new Date();
  const today = todayUS(now);
  const fetchSeasons = opts.fetch ?? tmdb.getTvSeasons;
  const [show] = await db.select({ status: shows.status, numberOfSeasons: shows.numberOfSeasons }).from(shows).where(eq(shows.tmdbId, showId));
  if (!show) return "missing";
  const existing = await db.select().from(showSeasons).where(eq(showSeasons.showId, showId));
  const last = new Map([...(await episodeSummary(db, showId))].map(([k, v]) => [k, v.last]));
  const plan = planRefresh({ status: show.status, seasons: existing, last, today, now });
  if (!opts.force && !plan.listDue && !plan.dueSeasons.length) return "fresh";

  // First request: the seasons we already know are due, or (a new show) our guess 0..N+1; the list that comes back says what else is needed.
  const known = new Set(existing.map((s) => s.seasonNumber));
  const guess = !existing.length ? Array.from({ length: Math.min(tmdb.TV_SEASON_APPENDS_MAX, (show.numberOfSeasons ?? 1) + 2) }, (_, i) => i) : opts.force ? [...known] : plan.dueSeasons;
  let res;
  try {
    res = await fetchSeasons(showId, guess);
  } catch (err) {
    if (err instanceof tmdb.TmdbError && err.status === 404) return "missing";
    throw err;
  }
  const listed = res.seasons.map((s) => s.season_number).filter((n) => Number.isInteger(n) && n >= 0);
  const details = new Map(res.details);
  // New seasons (not stored yet) always get their episodes; so do the due / forced ones the first request didn't carry.
  const wanted = new Set(listed.filter((n) => !known.has(n) || (opts.force ? true : plan.dueSeasons.includes(n))));
  const more = [...wanted].filter((n) => !details.has(n));
  for (let i = 0; i < more.length; i += tmdb.TV_SEASON_APPENDS_MAX) {
    const chunk = more.slice(i, i + tmdb.TV_SEASON_APPENDS_MAX);
    const r = await fetchSeasons(showId, chunk);
    for (const [n, d] of r.details) details.set(n, d);
  }
  await storeShowSeasons(db, showId, res.seasons, details, now);
  return "fetched";
}

/**
 * Store a season list and the episodes of the seasons in `details`. The FIRST store of a show is the baseline (its seasons are never
 * "newly announced"); a season that appears later, or gets its first date later, is the news `tv_season_announced` is about.
 * Seasons TMDB no longer lists are removed with their episodes. Watches are never touched.
 */
export async function storeShowSeasons(db: SyncDb, showId: number, list: tmdb.TmdbTvSeason[], details: Map<number, tmdb.TmdbTvSeasonDetails>, now = new Date()): Promise<void> {
  const existing = new Map((await db.select().from(showSeasons).where(eq(showSeasons.showId, showId))).map((s) => [s.seasonNumber, s]));
  const baseline = existing.size === 0;
  const seen = new Set<number>();
  const rows: (typeof showSeasons.$inferInsert)[] = [];
  for (const s of list) {
    const n = s.season_number;
    if (!Number.isInteger(n) || n < 0 || n > 999 || seen.has(n)) continue;
    seen.add(n);
    const d = details.get(n);
    const eps = (d?.episodes ?? []).filter((e) => Number.isInteger(e.episode_number) && (e.episode_number as number) >= 0);
    const firstEp = eps.map((e) => iso(e.air_date)).filter((x): x is string => !!x).sort()[0] ?? null;
    const airDate = iso(s.air_date) ?? iso(d?.air_date) ?? firstEp;
    const prev = existing.get(n);
    const newlyDated = !!prev && !prev.datedSeenAt && !!airDate;
    rows.push({
      showId,
      seasonNumber: n,
      name: s.name ?? d?.name ?? null,
      airDate,
      episodeCount: d ? Math.max(eps.length, s.episode_count ?? 0) : (s.episode_count ?? null),
      posterPath: s.poster_path ?? d?.poster_path ?? null,
      firstSeenAt: prev?.firstSeenAt ?? now,
      datedSeenAt: prev?.datedSeenAt ?? (airDate ? now : null),
      baseline: prev ? (newlyDated ? false : prev.baseline) : baseline,
      checkedAt: now,
      fetchedAt: d ? now : (prev?.fetchedAt ?? null),
    });
  }
  const gone = [...existing.keys()].filter((n) => !seen.has(n));
  await db.transaction(async (tx) => {
    if (gone.length) {
      await tx.delete(showSeasons).where(and(eq(showSeasons.showId, showId), inArray(showSeasons.seasonNumber, gone)));
      await tx.delete(showEpisodes).where(and(eq(showEpisodes.showId, showId), inArray(showEpisodes.seasonNumber, gone)));
    }
    if (rows.length) {
      await tx
        .insert(showSeasons)
        .values(rows)
        .onConflictDoUpdate({
          target: [showSeasons.showId, showSeasons.seasonNumber],
          set: {
            name: sql`excluded.name`, airDate: sql`excluded.air_date`, episodeCount: sql`excluded.episode_count`, posterPath: sql`excluded.poster_path`,
            datedSeenAt: sql`excluded.dated_seen_at`, baseline: sql`excluded.baseline`, checkedAt: sql`excluded.checked_at`, fetchedAt: sql`excluded.fetched_at`,
          },
        });
    }
    for (const [n, d] of details) {
      if (!seen.has(n)) continue;
      const eps = new Map<number, typeof showEpisodes.$inferInsert>();
      for (const e of d.episodes ?? []) {
        const num = e.episode_number;
        if (!Number.isInteger(num) || (num as number) < 0 || (num as number) > 99_999) continue;
        eps.set(num as number, {
          showId,
          seasonNumber: n,
          episodeNumber: num as number,
          name: e.name ? String(e.name).slice(0, 300) : null,
          airDate: iso(e.air_date),
          runtime: typeof e.runtime === "number" && e.runtime > 0 ? Math.round(e.runtime) : null,
          stillPath: e.still_path ?? null,
          overview: e.overview ? String(e.overview).slice(0, EPISODE_OVERVIEW_MAX) : null,
        });
      }
      const nums = [...eps.keys()];
      // TMDB renumbered, retitled or redated episodes: the IMDb ratings were matched to the old map, so the season is read from OMDb again.
      const before = await tx.select({ n: showEpisodes.episodeNumber, name: showEpisodes.name, airDate: showEpisodes.airDate }).from(showEpisodes).where(and(eq(showEpisodes.showId, showId), eq(showEpisodes.seasonNumber, n)));
      if (before.length && (before.length !== eps.size || before.some((b) => { const e = eps.get(b.n); return !e || (e.name ?? null) !== b.name || (e.airDate ?? null) !== b.airDate; }))) {
        await tx.update(showSeasons).set({ ratingsFetchedAt: null }).where(and(eq(showSeasons.showId, showId), eq(showSeasons.seasonNumber, n)));
      }
      await tx
        .delete(showEpisodes)
        .where(nums.length ? and(eq(showEpisodes.showId, showId), eq(showEpisodes.seasonNumber, n), notInArray(showEpisodes.episodeNumber, nums)) : and(eq(showEpisodes.showId, showId), eq(showEpisodes.seasonNumber, n)));
      const values = [...eps.values()];
      for (let i = 0; i < values.length; i += 500) {
        await tx
          .insert(showEpisodes)
          .values(values.slice(i, i + 500))
          .onConflictDoUpdate({
            target: [showEpisodes.showId, showEpisodes.seasonNumber, showEpisodes.episodeNumber],
            set: { name: sql`excluded.name`, airDate: sql`excluded.air_date`, runtime: sql`excluded.runtime`, stillPath: sql`excluded.still_path`, overview: sql`excluded.overview` },
          });
      }
    }
  });
}

/** What is stored for a show (no fetching). */
export async function readShowSeasons(db: SyncDb, showId: number): Promise<ShowSeasonsData> {
  const [seasons, episodes] = await Promise.all([
    db.select().from(showSeasons).where(eq(showSeasons.showId, showId)).orderBy(asc(showSeasons.seasonNumber)),
    db.select().from(showEpisodes).where(eq(showEpisodes.showId, showId)).orderBy(asc(showEpisodes.seasonNumber), asc(showEpisodes.episodeNumber)),
  ]);
  return { seasons, episodes };
}

/**
 * The show's seasons and episodes for a page or an action: what we have, after filling or refreshing it from TMDB when it is missing or
 * due (see the cadence above). A show nobody tracks is filled from a page view only within `SEASONS_VIEW_DAILY_BUDGET` per day; a TMDB
 * failure never breaks the caller (it gets what is stored, possibly nothing). The show must exist in `shows` (use `ensureShowBudgeted` first).
 */
export async function getShowSeasons(db: SyncDb, showId: number, opts: { now?: Date; fetch?: FetchSeasons; tracked?: boolean } = {}): Promise<ShowSeasonsData> {
  try {
    const [any] = await db.select({ n: sql<number>`1` }).from(showSeasons).where(eq(showSeasons.showId, showId)).limit(1);
    const allowed = any || opts.tracked || (await isTracked(db, showId)) || (await bumpDailyCounter(db, "ondemand_show_seasons", SEASONS_VIEW_DAILY_BUDGET));
    if (allowed) await refreshShowSeasons(db, showId, { now: opts.now, fetch: opts.fetch });
  } catch (err) {
    console.error(`show seasons failed for ${showId}:`, err instanceof Error ? err.message : err);
  }
  return readShowSeasons(db, showId);
}

/** Drop the cached seasons and episodes of shows nobody tracks that haven't been refreshed for `SEASONS_IDLE_DAYS`. Returns the shows dropped. */
export async function pruneSeasonCache(db: SyncDb, now = new Date()): Promise<number> {
  const cut = new Date(now.getTime() - SEASONS_IDLE_DAYS * 86_400_000);
  const tracked = await trackedShowIds(db);
  const idle = (
    await db
      .select({ id: showSeasons.showId })
      .from(showSeasons)
      .groupBy(showSeasons.showId)
      .having(sql`max(${showSeasons.checkedAt}) < ${cut.toISOString()}::timestamptz`)
  ).map((r) => r.id).filter((id) => !tracked.includes(id));
  for (let i = 0; i < idle.length; i += 500) {
    const chunk = idle.slice(i, i + 500);
    await db.delete(showEpisodes).where(inArray(showEpisodes.showId, chunk));
    await db.delete(showSeasons).where(inArray(showSeasons.showId, chunk));
  }
  return idle.length;
}
