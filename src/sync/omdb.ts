/**
 * IMDb episode ratings from OMDb (`runOmdbSync`, `pnpm sync:omdb`, the last step of the workflow's `sync-tv` job). The site never calls OMDb.
 *
 * What: one OMDb request per season (`?i=<show imdb id>&Season=<n>`) returns every episode's IMDb rating; it is stored on the cached episodes
 * (`show_episodes.imdb_rating` / `imdb_id`) and the season's `ratings_fetched_at` says when it was read, so a refresh is per request.
 * Which: seasons that are in the season cache (shows somebody tracks or viewed) of shows with an IMDb id; tracked shows first, never-read seasons
 * first, then the most overdue. When: by the age of the season's latest aired episode (omdb-logic.ts): 14 days or less → daily, up to ~3 months →
 * weekly, older → every 90 days; a season with nothing aired is skipped. Budget: `OMDB_DAILY_CAP` (800) requests per UTC day in `sync_state`
 * (`omdb_day`); OMDb's own "Request limit reached!" stops the run and spends the rest of the day. Without `OMDB_API_KEY` nothing happens.
 */
import { and, eq, gt, isNotNull, notInArray, sql } from "drizzle-orm";
import { showEpisodes, shows, showSeasons, syncState } from "../db/schema";
import { todayUS } from "../lib/format";
import { fetchOmdbSeason, type OmdbEpisode, type OmdbSeasonResult } from "../lib/omdb";
import { bumpDailyCounter } from "./ondemand";
import { OMDB_COUNTER_KEY, OMDB_DAILY_CAP, pickSeasons, type SeasonCandidate } from "./omdb-logic";
import type { SyncDb } from "./run";
import { trackedShowIds } from "./tv-seasons";

export type OmdbStop = "done" | "cap" | "limit" | "key" | "deadline" | "errors" | "max" | "no_key";
export interface OmdbSummary {
  /** Requests made. */
  calls: number;
  /** Seasons whose ratings were stored, episodes that got a rating, seasons OMDb doesn't know, failed requests. */
  seasons: number;
  rated: number;
  notFound: number;
  errors: number;
  stop: OmdbStop;
}

/** This many failed requests in a row (network, 5xx) end the run: OMDb is down, try next time. */
const MAX_CONSECUTIVE_ERRORS = 5;

const utcToday = () => new Date().toISOString().slice(0, 10);

/** Every season of the season cache that could be read, with what the schedule needs. */
export async function loadCandidates(db: SyncDb, now = new Date()): Promise<SeasonCandidate[]> {
  const today = todayUS(now);
  const [rows, tracked] = await Promise.all([
    db
      .select({
        showId: showSeasons.showId,
        imdbId: shows.imdbId,
        season: showSeasons.seasonNumber,
        fetchedAt: showSeasons.ratingsFetchedAt,
        latestAired: sql<string | null>`(select max(e.air_date)::text from show_episodes e where e.show_id = ${showSeasons.showId} and e.season_number = ${showSeasons.seasonNumber} and e.air_date <= ${today})`,
      })
      .from(showSeasons)
      .innerJoin(shows, eq(shows.tmdbId, showSeasons.showId))
      .where(and(isNotNull(shows.imdbId), gt(showSeasons.seasonNumber, 0))),
    trackedShowIds(db),
  ]);
  const t = new Set(tracked);
  return rows.map((r) => ({ showId: r.showId, imdbId: r.imdbId as string, season: r.season, tracked: t.has(r.showId), latestAired: r.latestAired, fetchedAt: r.fetchedAt }));
}

/** Store one season's ratings on the cached episodes (episodes OMDb doesn't list lose theirs; an empty answer changes nothing) and stamp the season. Returns how many got a rating. */
export async function storeSeasonRatings(db: SyncDb, showId: number, season: number, episodes: OmdbEpisode[], now = new Date()): Promise<number> {
  await db.transaction(async (tx) => {
    if (episodes.length) {
      const values = sql.join(episodes.map((e) => sql`(${e.episode}::int, ${e.rating}::real, ${e.imdbId}::text)`), sql`, `);
      await tx.execute(sql`update show_episodes as t set imdb_rating = v.rating, imdb_id = v.imdb_id from (values ${values}) as v(episode, rating, imdb_id) where t.show_id = ${showId} and t.season_number = ${season} and t.episode_number = v.episode`);
    }
    // An empty answer (a transient glitch looks the same) keeps what we have; otherwise episodes OMDb doesn't list lose their rating.
    if (episodes.length) {
      await tx
        .update(showEpisodes)
        .set({ imdbRating: null, imdbId: null })
        .where(and(eq(showEpisodes.showId, showId), eq(showEpisodes.seasonNumber, season), notInArray(showEpisodes.episodeNumber, episodes.map((e) => e.episode)), sql`(${showEpisodes.imdbRating} is not null or ${showEpisodes.imdbId} is not null)`));
    }
    await tx.update(showSeasons).set({ ratingsFetchedAt: now }).where(and(eq(showSeasons.showId, showId), eq(showSeasons.seasonNumber, season)));
  });
  return episodes.filter((e) => e.rating !== null).length;
}

/** OMDb said the day's allowance is spent: use up our counter too, so no run starts again before the UTC day changes. */
async function spendDay(db: SyncDb, today: string) {
  await db
    .insert(syncState)
    .values({ key: OMDB_COUNTER_KEY, value: { date: today, count: OMDB_DAILY_CAP } })
    .onConflictDoUpdate({ target: syncState.key, set: { value: { date: today, count: OMDB_DAILY_CAP }, updatedAt: new Date() } });
}

export async function runOmdbSync(
  db: SyncDb,
  opts: { apiKey: string | undefined; deadline: number; now?: Date; maxCalls?: number; fetchSeason?: (imdbId: string, season: number, apiKey: string) => Promise<OmdbSeasonResult>; log?: (msg: string) => void },
): Promise<OmdbSummary> {
  const log = opts.log ?? (() => {});
  const s: OmdbSummary = { calls: 0, seasons: 0, rated: 0, notFound: 0, errors: 0, stop: "done" };
  if (!opts.apiKey) {
    log("OMDB_API_KEY not set; skipping");
    return { ...s, stop: "no_key" };
  }
  const now = opts.now ?? new Date();
  const fetchSeason = opts.fetchSeason ?? ((id, n, key) => fetchOmdbSeason(id, n, key));
  const queue = pickSeasons(await loadCandidates(db, now), todayUS(now), now, opts.maxCalls ?? OMDB_DAILY_CAP);
  let failures = 0;
  for (const c of queue) {
    if (Date.now() >= opts.deadline) return { ...s, stop: "deadline" };
    if (opts.maxCalls !== undefined && s.calls >= opts.maxCalls) return { ...s, stop: "max" };
    if (!(await bumpDailyCounter(db, OMDB_COUNTER_KEY, OMDB_DAILY_CAP, utcToday()))) return { ...s, stop: "cap" };
    s.calls++;
    const r = await fetchSeason(c.imdbId, c.season, opts.apiKey);
    if (r.kind === "limit") {
      await spendDay(db, utcToday());
      log("OMDb request limit reached; stopping for the day");
      return { ...s, stop: "limit" };
    }
    if (r.kind === "key") {
      log("OMDb refused the API key; stopping");
      return { ...s, stop: "key" };
    }
    if (r.kind === "error") {
      s.errors++;
      log(`OMDb failed for ${c.imdbId} season ${c.season}: ${r.message}`);
      if (++failures >= MAX_CONSECUTIVE_ERRORS) return { ...s, stop: "errors" };
      continue;
    }
    failures = 0;
    if (r.kind === "not_found") {
      s.notFound++;
      await db.update(showSeasons).set({ ratingsFetchedAt: now }).where(and(eq(showSeasons.showId, c.showId), eq(showSeasons.seasonNumber, c.season)));
      continue;
    }
    s.rated += await storeSeasonRatings(db, c.showId, c.season, r.episodes, now);
    s.seasons++;
  }
  return s;
}
