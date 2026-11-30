/**
 * Server-side helpers of the TV tracking UI: what the show page / library send to the browser, and the session-scoped "clear my progress".
 * Session-free like tv-watch.ts: every function takes the acting `userId` (the server actions and pages pass the SESSION user) and scopes
 * every statement to it. A signed-out visitor is `userId = null`: they read the same seasons and episodes with nothing watched.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { todayUS } from "./format";
import { retractFriendReview } from "./friend-review-bundles";
import { computeProgress, epKey } from "./tv-tracking";
import { getEpisodeReviewCounts, getMyEpisodeTakes, getMySeasonTakes, getSeasonFriendAverages, getSeasonReviewCounts } from "./tv-reviews";
import { toEpisodeUI, toTrackingData, type EpisodeUI, type TrackingData } from "./tv-ui";
import { getSeasonEpisodes, getShowProgress, getUpNext } from "./tv-watch";
import { clearShowProgressInput } from "./tv-validation";

const { userEpisodeWatches, userSeasonRatings, userEpisodeRatings, userSeasonReviews, userTitles, showEpisodes, titleNotify } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** No user id ever equals this (user ids are generated strings), so queries for a signed-out visitor find no watches, ratings or shelf. */
const NOBODY = "";

/** The Seasons section's data: progress of the user (or of nobody) through the show; `ensure` fills / refreshes the episode cache first. */
export async function getTrackingData(db: Db, userId: string | null, showId: number, opts: { ensure?: boolean; now?: Date; /** "Hide ratings": no IMDb season averages, no friends' average, no counts of other people's reviews. */ hideRatings?: boolean } = {}): Promise<TrackingData> {
  const data = toTrackingData(await getShowProgress(db, userId ?? NOBODY, showId, opts));
  if (!userId) return data;
  // The season rows' social side: my review, friends' average, how many reviews I may read (none of the last two when ratings are hidden).
  const hide = opts.hideRatings === true;
  const [mine, avg, counts] = await Promise.all([getMySeasonTakes(db, userId, showId), hide ? Promise.resolve({} as Awaited<ReturnType<typeof getSeasonFriendAverages>>) : getSeasonFriendAverages(db, userId, showId), hide ? Promise.resolve({} as Awaited<ReturnType<typeof getSeasonReviewCounts>>) : getSeasonReviewCounts(db, userId, showId)]);
  const add = <T extends { season: number }>(s: T) => ({ ...s, review: mine[s.season]?.review ?? null, reviewVisibility: mine[s.season]?.visibility, friendAvg: avg[s.season] ?? null, reviews: counts[s.season] ?? null });
  return { ...data, seasons: data.seasons.map(add), specials: data.specials ? add(data.specials) : null };
}

/** One season's episodes for the browser; a show on Watched without episode watches reads as watched (see `toTrackingData`). */
export async function getSeasonUI(db: Db, userId: string | null, showId: number, season: number, now = new Date(), opts: { hideRatings?: boolean } = {}): Promise<EpisodeUI[]> {
  const uid = userId ?? NOBODY;
  const hide = opts.hideRatings === true;
  const [eps, [ut], [any], mine, counts] = await Promise.all([
    getSeasonEpisodes(db, uid, showId, season, now, { hideRatings: hide }),
    db.select({ status: userTitles.status }).from(userTitles).where(and(eq(userTitles.userId, uid), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, showId))),
    db.select({ n: sql<number>`count(*)::int` }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, uid), eq(userEpisodeWatches.showId, showId))),
    userId ? getMyEpisodeTakes(db, userId, showId, season) : Promise.resolve({}),
    hide ? Promise.resolve({} as Awaited<ReturnType<typeof getEpisodeReviewCounts>>) : getEpisodeReviewCounts(db, userId, showId, season),
  ]);
  const assumed = ut?.status === "watched" && (any?.n ?? 0) === 0;
  return eps.map((e) => {
    const m = (mine as Awaited<ReturnType<typeof getMyEpisodeTakes>>)[e.episode];
    return { ...toEpisodeUI(e, assumed), rating: m?.rating ?? null, review: m?.review ?? null, reviewVisibility: m?.visibility, reviews: counts[e.episode] ?? null };
  });
}

/** How many episodes the user checked off for a show (the remove menu asks about clearing them only when there are some). */
export async function watchedEpisodeCount(db: Db, userId: string, showId: number): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, showId)));
  return r?.n ?? 0;
}

/** The user's own notification choice for a show (all / seasons / off), or null = the shelf's default. */
export async function getShowNotifyMode(db: Db, userId: string, showId: number): Promise<schema.TitleNotifyMode | null> {
  const [r] = await db.select({ m: titleNotify.mode }).from(titleNotify).where(and(eq(titleNotify.userId, userId), eq(titleNotify.mediaType, "tv"), eq(titleNotify.tmdbId, showId)));
  return r?.m ?? null;
}

/**
 * "Also clear your episode progress, episode ratings and reviews?": delete the user's episode watches, season ratings, episode ratings and
 * reviews, and season reviews of one show. Only the user's own rows; the shelf row, rating and review of the show itself are `removeTitle`'s
 * business. Returns how many of each went. Season / episode reviews that friends could have read are taken back out of today's friend bells.
 */
export async function clearShowProgress(db: Db, userId: string, raw: unknown): Promise<{ watches: number; ratings: number; episodeRatings: number; reviews: number }> {
  const { showId } = clearShowProgressInput.parse(raw);
  const gone = await db.transaction(async (tx) => {
    const w = await tx.delete(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), eq(userEpisodeWatches.showId, showId))).returning({ e: userEpisodeWatches.episodeNumber });
    const r = await tx.delete(userSeasonRatings).where(and(eq(userSeasonRatings.userId, userId), eq(userSeasonRatings.showId, showId))).returning({ s: userSeasonRatings.seasonNumber });
    const e = await tx.delete(userEpisodeRatings).where(and(eq(userEpisodeRatings.userId, userId), eq(userEpisodeRatings.showId, showId))).returning({ s: userEpisodeRatings.seasonNumber, e: userEpisodeRatings.episodeNumber, rating: userEpisodeRatings.rating, review: userEpisodeRatings.review, v: userEpisodeRatings.reviewVisibility });
    const sr = await tx.delete(userSeasonReviews).where(and(eq(userSeasonReviews.userId, userId), eq(userSeasonReviews.showId, showId))).returning({ s: userSeasonReviews.seasonNumber, v: userSeasonReviews.reviewVisibility });
    return { w, r, e, sr };
  });
  for (const x of gone.e) if (x.review !== null && x.v !== "private") await retractFriendReview(db, userId, { kind: "episode", tmdbId: showId, season: x.s, episode: x.e });
  for (const x of gone.sr) if (x.v !== "private") await retractFriendReview(db, userId, { kind: "season", tmdbId: showId, season: x.s, episode: null });
  return { watches: gone.w.length, ratings: gone.r.length, episodeRatings: gone.e.filter((x) => x.rating !== null).length, reviews: gone.e.filter((x) => x.review !== null).length + gone.sr.length };
}

/* ───────────────────────── library: "S3 · 4 of 10" ───────────────────────── */

export type ShowProgressLine = {
  /** The season the user is in (the up-next episode's, else the last one aired) and how far through it. */
  season: number;
  watched: number;
  aired: number;
  /** Overall: aired real episodes, those watched, and the percentage (0–100). */
  totalAired: number;
  totalWatched: number;
  pct: number;
  /** Everything aired is watched. */
  complete: boolean;
};

/** Progress lines for the user's shows (cached episodes only: a show without them is absent). Specials never count. */
export async function getProgressLines(db: Db, userId: string, showIds: number[], now = new Date()): Promise<Map<number, ShowProgressLine>> {
  const out = new Map<number, ShowProgressLine>();
  const ids = [...new Set(showIds)].slice(0, 500);
  if (!ids.length) return out;
  const today = todayUS(now);
  const [eps, watches] = await Promise.all([
    db.select({ show: showEpisodes.showId, s: showEpisodes.seasonNumber, e: showEpisodes.episodeNumber, air: showEpisodes.airDate }).from(showEpisodes).where(and(inArray(showEpisodes.showId, ids), sql`${showEpisodes.seasonNumber} > 0`)),
    db.select({ show: userEpisodeWatches.showId, s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber }).from(userEpisodeWatches).where(and(eq(userEpisodeWatches.userId, userId), inArray(userEpisodeWatches.showId, ids))),
  ]);
  const epsBy = Map.groupBy(eps, (e) => e.show);
  const watchBy = Map.groupBy(watches, (w) => w.show);
  for (const [id, list] of epsBy) {
    const w = new Set((watchBy.get(id) ?? []).map((x) => epKey(x.s, x.e)));
    const p = computeProgress(list.map((e) => ({ season: e.s, episode: e.e, airDate: e.air })), w, today);
    if (!p.aired) continue;
    const cur = p.upNext?.season ?? p.lastAired?.season ?? p.seasons[0]?.season ?? 1;
    const s = p.seasons.find((x) => x.season === cur);
    out.set(id, { season: cur, watched: s?.watched ?? 0, aired: s?.aired ?? 0, totalAired: p.aired, totalWatched: p.watched, pct: p.pct, complete: p.complete });
  }
  return out;
}

/* ───────────────────────── Continue watching ───────────────────────── */

/** One card of "Continue watching" (plain JSON: it goes to a client component). */
export type ContinueItem = {
  showId: number;
  name: string;
  backdropPath: string | null;
  posterPath: string | null;
  season: number;
  episode: number;
  episodeName: string | null;
  /** Aired episodes waiting (1 = just this one). */
  behind: number;
  /** Aired episodes watched / aired in total, and the percentage. */
  watched: number;
  aired: number;
  pct: number;
};

/** The user's Watching shows with an aired episode waiting, most recent first, with their progress (cached episodes only). */
export async function getContinueWatching(db: Db, userId: string, limit = 12, now = new Date()): Promise<ContinueItem[]> {
  const items = await getUpNext(db, userId, limit, now);
  if (!items.length) return [];
  const lines = await getProgressLines(db, userId, items.map((i) => i.showId), now);
  return items.map((i) => {
    const l = lines.get(i.showId);
    return {
      showId: i.showId,
      name: i.name,
      backdropPath: i.backdropPath,
      posterPath: i.posterPath,
      season: i.episode.season,
      episode: i.episode.episode,
      episodeName: i.episode.name,
      behind: i.behind,
      watched: l?.totalWatched ?? 0,
      aired: l?.totalAired ?? 0,
      pct: l?.pct ?? 0,
    };
  });
}
