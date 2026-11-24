import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";
import { ITEM_COLUMNS, toItems, type Thresholds } from "./movies-query";
import type { KnownMovie } from "./search";

const { movies, ratings } = schema;
type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

/** What we know about these TMDB ids (listed or not): one query for the movies, plus the usual genre / service lookups. */
export async function getKnownMovies(db: AnyDb, ids: number[], t: Thresholds): Promise<Map<number, KnownMovie>> {
  const out = new Map<number, KnownMovie>();
  if (!ids.length) return out;
  const rows = await db
    .select({
      ...ITEM_COLUMNS,
      usDigitalDate: movies.usDigitalDate,
      usPhysicalDate: movies.usPhysicalDate,
      mdblistDigitalDate: movies.mdblistDigitalDate,
      inTheaters: movies.inTheaters,
      isListed: movies.isListed,
    })
    .from(movies)
    .leftJoin(ratings, eq(ratings.movieId, movies.tmdbId))
    .where(inArray(movies.tmdbId, ids));
  const items = await toItems(db, rows, t);
  rows.forEach((r, i) => {
    out.set(r.tmdbId, {
      item: items[i],
      usDigitalDate: r.usDigitalDate,
      usPhysicalDate: r.usPhysicalDate,
      mdblistDigitalDate: r.mdblistDigitalDate,
      upcomingHomeDate: r.upcomingHomeDate,
      inTheaters: r.inTheaters,
      isListed: r.isListed,
    });
  });
  return out;
}
