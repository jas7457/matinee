/**
 * IMDb episode ratings from OMDb (`runOmdbSync`, `pnpm sync:omdb`, the last step of the workflow's `sync-tv` job). The site never calls OMDb.
 *
 * What: one OMDb request per season (`?i=<show imdb id>&Season=<n>`) returns every episode's IMDb rating; it is stored on the cached episodes
 * (`show_episodes.imdb_rating` / `imdb_id`) and the season's `ratings_fetched_at` says when it was read, so a refresh is per request.
 * Which: seasons that are in the season cache (shows somebody tracks or viewed) of shows with an IMDb id; tracked shows first, never-read seasons
 * first, then the most overdue. When: by the age of the season's latest aired episode (omdb-logic.ts): 14 days or less → daily, up to ~3 months →
 * weekly, older → every 90 days; a season with nothing aired is skipped. Budget: `OMDB_DAILY_CAP` (800) requests per UTC day in `sync_state`
 * (`omdb_day`); OMDb's own "Request limit reached!" stops the run and spends the rest of the day. Without `OMDB_API_KEY` nothing happens.
 * Matching: by evidence (air dates, titles; numbers only when everything agrees), see `matchSeason` in omdb-logic.ts. A season OMDb refuses on a well-formed
 * answer is pushed back a day; one where nothing matched is read again after 30 days.
 */
import { and, eq, gt, isNotNull, notInArray, sql } from "drizzle-orm";
import { showEpisodes, shows, showSeasons, syncState } from "../db/schema";
import { todayUS } from "../lib/format";
import { fetchOmdbSeason, type OmdbEpisode, type OmdbSeasonResult } from "../lib/omdb";
import { bumpDailyCounter } from "./ondemand";
import { matchSeason, NO_MATCH_RETRY_DAYS, OMDB_COUNTER_KEY, OMDB_DAILY_CAP, pickSeasons, ratingsIntervalDays, REJECTED_RETRY_DAYS, stampForRetry, type SeasonCandidate } from "./omdb-logic";
import type { SyncDb } from "./run";
import { trackedShowIds } from "./tv-seasons";

export type OmdbStop = "done" | "cap" | "limit" | "key" | "deadline" | "errors" | "max" | "no_key";
export interface OmdbSummary {
  /** Requests made. */
  calls: number;
  /** Seasons whose ratings were stored, episodes that got a rating, seasons OMDb doesn't know, seasons it refused (retried tomorrow), failed requests. */
  seasons: number;
  rated: number;
  notFound: number;
  rejected: number;
  errors: number;
  /** Seasons where OMDb had episodes but none matched ours (read again in 30 days). */
  noMatch: number;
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
      .where(and(isNotNull(shows.imdbId), sql`${shows.imdbId} ~ '^tt[0-9]{5,12}$'`, gt(showSeasons.seasonNumber, 0))),
    trackedShowIds(db),
  ]);
  const t = new Set(tracked);
  return rows.map((r) => ({ showId: r.showId, imdbId: r.imdbId as string, season: r.season, tracked: t.has(r.showId), latestAired: r.latestAired, fetchedAt: r.fetchedAt }));
}

export interface SeasonStored {
  /** TMDB episodes of the season we have, OMDb entries received, pairs matched (`matchSeason`), matched ones that got a rating. */
  tmdb: number;
  omdb: number;
  matched: number;
  rated: number;
}

/**
 * Store one season's ratings on the cached episodes and stamp the season. OMDb's entries are matched to our TMDB episodes by evidence
 * (`matchSeason`: air dates, titles, numbers only when everything agrees; uncertain ones are skipped); every episode of the season left
 * unmatched loses its rating and IMDb id (an empty answer, which a transient glitch looks like too, changes nothing). A season where OMDb
 * had episodes but none matched (wrong IMDb id, a different cut) is stamped to be read again only after `NO_MATCH_RETRY_DAYS`.
 */
export async function storeSeasonRatings(db: SyncDb, showId: number, season: number, episodes: OmdbEpisode[], now = new Date()): Promise<SeasonStored> {
  const today = todayUS(now);
  return db.transaction(async (tx) => {
    const ours = await tx
      .select({ episode: showEpisodes.episodeNumber, name: showEpisodes.name, airDate: showEpisodes.airDate })
      .from(showEpisodes)
      .where(and(eq(showEpisodes.showId, showId), eq(showEpisodes.seasonNumber, season)));
    const pairs = episodes.length ? matchSeason(ours, episodes, today) : [];
    if (pairs.length) {
      const values = sql.join(pairs.map((p) => sql`(${p.tmdb}::int, ${p.omdb.rating}::real, ${p.omdb.imdbId}::text)`), sql`, `);
      await tx.execute(sql`update show_episodes as t set imdb_rating = v.rating, imdb_id = v.imdb_id from (values ${values}) as v(episode, rating, imdb_id) where t.show_id = ${showId} and t.season_number = ${season} and t.episode_number = v.episode`);
    }
    if (episodes.length) {
      const keep = pairs.map((p) => p.tmdb);
      await tx
        .update(showEpisodes)
        .set({ imdbRating: null, imdbId: null })
        .where(and(eq(showEpisodes.showId, showId), eq(showEpisodes.seasonNumber, season), keep.length ? notInArray(showEpisodes.episodeNumber, keep) : undefined, sql`(${showEpisodes.imdbRating} is not null or ${showEpisodes.imdbId} is not null)`));
    }
    const noMatch = episodes.length > 0 && pairs.length === 0;
    const every = ratingsIntervalDays(ours.map((e) => e.airDate).filter((d): d is string => !!d && d <= today).sort().pop() ?? null, today);
    await tx
      .update(showSeasons)
      .set({ ratingsFetchedAt: noMatch ? stampForRetry(now, every, NO_MATCH_RETRY_DAYS) : now })
      .where(and(eq(showSeasons.showId, showId), eq(showSeasons.seasonNumber, season)));
    return { tmdb: ours.length, omdb: episodes.length, matched: pairs.length, rated: pairs.filter((p) => p.omdb.rating !== null).length };
  });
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
  const s: OmdbSummary = { calls: 0, seasons: 0, rated: 0, notFound: 0, rejected: 0, errors: 0, noMatch: 0, stop: "done" };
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
    if (r.kind === "rejected") {
      // OMDb said no on a well-formed answer: it will most likely say it again today, so don't let it block the queue; ask again tomorrow.
      s.rejected++;
      failures = 0;
      log(`OMDb rejected ${c.imdbId} season ${c.season}: ${r.message}; trying again tomorrow`);
      await db.update(showSeasons).set({ ratingsFetchedAt: stampForRetry(now, ratingsIntervalDays(c.latestAired, todayUS(now)), REJECTED_RETRY_DAYS) }).where(and(eq(showSeasons.showId, c.showId), eq(showSeasons.seasonNumber, c.season)));
      continue;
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
    const st = await storeSeasonRatings(db, c.showId, c.season, r.episodes, now);
    s.rated += st.rated;
    s.seasons++;
    if (r.episodes.length && !st.matched) s.noMatch++;
    log(`${c.imdbId} season ${c.season}: matched ${st.matched}/${st.tmdb} episodes (${st.omdb} on IMDb, ${st.rated} rated)${r.episodes.length && !st.matched ? "; none matched, read again in ${NO_MATCH_RETRY_DAYS} days" : ""}`);
  }
  return s;
}
