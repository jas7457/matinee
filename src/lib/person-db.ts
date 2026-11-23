import "server-only";
import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { providers, ratings, services } from "@/db/schema";
import { rowScore, type RowScores } from "./person";

/** Scores we have for some movies (one query), as the filmography rows show them. */
export async function getRowScores(db: Db, ids: number[], t: { minCritics: number; minVotes: number }): Promise<Map<number, RowScores>> {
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
