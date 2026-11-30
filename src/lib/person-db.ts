import type { CountryCode } from "./countries";
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { providers, ratings, services, showAvailability, showRatings, shows } from "@/db/schema";
import { todayUS } from "./format";
import { rowScore, type RowScores, type TvRowInfo } from "./person";
import { showYears } from "./show-format";

/** Scores we have for some movies (one query), as the filmography rows show them. */
export async function getRowScores(db: Db, ids: number[], t: { minCritics: number; minVotes: number; hideRatings?: boolean }): Promise<Map<number, RowScores>> {
  const out = new Map<number, RowScores>();
  if (!ids.length) return out;
  const rows = await db
    .select({ id: ratings.movieId, rtCritic: ratings.rtCritic, rtCriticCount: ratings.rtCriticCount, imdbRating: ratings.imdbRating, imdbVotes: ratings.imdbVotes })
    .from(ratings)
    .where(inArray(ratings.movieId, ids));
  for (const r of rows) {
    const s = rowScore(r, t);
    if (s.rt !== undefined || s.imdb !== undefined) out.set(r.id, s);
  }
  return out;
}

/** TMDB providers → our service keys, and our services' logos (both tiny tables). */
export async function getServiceCatalog(db: Db) {
  const [prov, svc] = await Promise.all([
    db.select({ id: providers.id, serviceKey: providers.serviceKey }).from(providers),
    db.select({ key: services.key, name: services.name, logoPath: services.logoPath }).from(services),
  ]);
  return { providers: prov, logos: new Map(svc.map((s) => [s.key, { name: s.name, logoPath: s.logoPath }])) };
}

/** Shows we hold, for the filmography's TV rows (one query): their run ("2022–present") and scores. Shows we don't hold are simply absent. */
export async function getShowRowInfo(db: Db, ids: number[], t: { minCritics: number; minVotes: number; hideRatings?: boolean }): Promise<Map<number, TvRowInfo>> {
  const out = new Map<number, TvRowInfo>();
  if (!ids.length) return out;
  const rows = await db
    .select({
      id: shows.tmdbId,
      firstAirDate: shows.firstAirDate,
      lastAirDate: shows.lastAirDate,
      status: shows.status,
      rtCritic: showRatings.rtCritic,
      rtCriticCount: showRatings.rtCriticCount,
      imdbRating: showRatings.imdbRating,
      imdbVotes: showRatings.imdbVotes,
    })
    .from(shows)
    .leftJoin(showRatings, eq(showRatings.showId, shows.tmdbId))
    .where(inArray(shows.tmdbId, ids));
  const today = todayUS();
  for (const r of rows) out.set(r.id, { years: showYears(r, today), scores: rowScore(r, t) });
  return out;
}

/**
 * Which of these shows stream in the US (subscription, free or ad-supported; rent / buy don't count) according to OUR database, on
 * one of `providerIds` when given. Shows we don't hold are absent: Watch tonight never spends a TMDB request on them.
 */
export async function getStreamingShowIds(db: Db, ids: number[], country: CountryCode, providerIds: number[] = []): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await db
    .selectDistinct({ id: showAvailability.showId })
    .from(showAvailability)
    .where(and(inArray(showAvailability.showId, ids), eq(showAvailability.country, country), inArray(showAvailability.type, ["flatrate", "free", "ads"]), providerIds.length ? inArray(showAvailability.providerId, providerIds) : undefined));
  return new Set(rows.map((r) => r.id));
}
