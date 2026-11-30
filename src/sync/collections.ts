/**
 * Movie series (TMDB collections), a step of the daily sync:
 *
 *  1. refreshCollections: `/collection/{id}` once per collection that any movie of ours belongs to (`movies.collection_id`, read from the
 *     details call syncMovie already makes), stored compactly in `collections`; refreshed weekly (COLLECTION_REFRESH_DAYS). Collections
 *     with a movie on someone's shelf go first.
 *  2. backfillCollectionIds: a targeted one-off / catch-up for movies whose `belongs_to_collection` we haven't read yet (saved movies,
 *     then upcoming, then 2024+), with a plain `/movie/{id}` per movie. Everything else is filled by the normal tiered re-check.
 * No notifications: "new part of a series" alerts were removed (old `series_*` rows are hidden by `listNotifications`).
 */
import { movieFirstReleaseAnywhere, movieInTheatersAnywhere, movieListedAnywhere, movieUpcomingAheadAnywhere } from "./country-sql";
import { and, asc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { collections, movies, type CollectionPart } from "../db/schema";
import { mergeParts, parseCollection, type RawCollection } from "../lib/collections";
import { todayUS } from "../lib/format";
import * as tmdb from "../lib/tmdb";
import type { SyncDb } from "./run";

export const COLLECTION_REFRESH_DAYS = 7;
/** Most collections one sync run refreshes. */
export const COLLECTIONS_PER_RUN = 400;

export type CollectionRow = typeof collections.$inferSelect;

/** Parse TMDB's collection and store it, keeping the parts' `seenAt` (first storing = baseline). Null when TMDB's data isn't usable. */
export async function storeCollection(db: SyncDb, raw: RawCollection, now = new Date()): Promise<CollectionRow | null> {
  const c = parseCollection(raw);
  if (!c) return null;
  const [prev] = await db.select({ parts: collections.parts }).from(collections).where(eq(collections.id, c.id));
  const parts = mergeParts(prev?.parts ?? null, c.parts, todayUS(now));
  const values = { name: c.name, posterPath: c.posterPath, backdropPath: c.backdropPath, parts, fetchedAt: now };
  const [row] = await db
    .insert(collections)
    .values({ id: c.id, ...values, createdAt: now })
    .onConflictDoUpdate({ target: collections.id, set: values })
    .returning();
  return row ?? null;
}

/** One TMDB call + store. Null when TMDB doesn't know the collection. */
export async function fetchAndStoreCollection(db: SyncDb, id: number, now = new Date()): Promise<CollectionRow | null> {
  try {
    return await storeCollection(db, await tmdb.getCollection(id), now);
  } catch (err) {
    if (err instanceof tmdb.TmdbError && err.status === 404) return null;
    throw err;
  }
}

/** Collections some movie belongs to that we have never fetched or last fetched over a week ago (collections with a shelved movie first, then the oldest). */
export async function dueCollections(db: SyncDb, now = new Date(), limit = COLLECTIONS_PER_RUN): Promise<number[]> {
  const stale = new Date(now.getTime() - COLLECTION_REFRESH_DAYS * 86_400_000);
  const rows = await db
    .select({
      id: movies.collectionId,
      shelved: sql<boolean>`bool_or(exists (select 1 from user_titles ut where ut.tmdb_id = ${movies.tmdbId} and ut.media_type = 'movie'))`,
      fetched: sql<Date | null>`min(${collections.fetchedAt})`,
    })
    .from(movies)
    .leftJoin(collections, eq(collections.id, movies.collectionId))
    .where(and(isNotNull(movies.collectionId), or(isNull(collections.id), lt(collections.fetchedAt, stale))))
    .groupBy(movies.collectionId)
    .orderBy(sql`bool_or(exists (select 1 from user_titles ut where ut.tmdb_id = ${movies.tmdbId} and ut.media_type = 'movie')) desc`, sql`min(${collections.fetchedAt}) asc nulls first`, asc(movies.collectionId))
    .limit(limit);
  return rows.map((r) => r.id!).filter((id): id is number => typeof id === "number");
}

export async function refreshCollections(db: SyncDb, deadline: number, now = new Date()): Promise<{ refreshed: number; failed: number }> {
  const ids = await dueCollections(db, now);
  let refreshed = 0;
  let failed = 0;
  for (let i = 0; i < ids.length && Date.now() < deadline; i += 4) {
    const chunk = ids.slice(i, i + 4);
    const res = await Promise.allSettled(chunk.map((id) => fetchAndStoreCollection(db, id, now)));
    res.forEach((r, j) => {
      if (r.status === "fulfilled") refreshed++;
      else {
        failed++;
        console.error(`collection ${chunk[j]} failed:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
  }
  return { refreshed, failed };
}

/** Movies whose collection we haven't read yet, most important first: on a shelf, upcoming / in theaters, first US release 2024 or later, then the rest of the listed ones. */
export async function uncheckedMovies(db: SyncDb, limit: number, tiers: ("shelved" | "upcoming" | "recent" | "listed")[] = ["shelved", "upcoming", "recent", "listed"]): Promise<number[]> {
  const today = todayUS();
  const tier = sql<number>`case
    when exists (select 1 from user_titles ut where ut.tmdb_id = ${movies.tmdbId} and ut.media_type = 'movie') then 0
    when ${movies.inTheaters} or ${movieInTheatersAnywhere} or ${movieUpcomingAheadAnywhere(today)} or ${movies.upcomingTheatricalDate} > ${today} or ${movies.upcomingHomeDate} > ${today} then 1
    when ${movieFirstReleaseAnywhere} >= '2024-01-01' and ${movieListedAnywhere} then 2
    when ${movieListedAnywhere} then 3
    else 4 end`;
  const wanted = tiers.map((t) => ({ shelved: 0, upcoming: 1, recent: 2, listed: 3 })[t]);
  const rows = await db
    .select({ id: movies.tmdbId, tier })
    .from(movies)
    .where(and(isNull(movies.collectionCheckedAt), eq(movies.adult, false), sql`${tier} in (${sql.join(wanted.map((w) => sql`${w}`), sql`, `)})`))
    .orderBy(tier, sql`${movies.tmdbPopularity} desc nulls last`)
    .limit(limit);
  return rows.map((r) => r.id);
}

/** Read `belongs_to_collection` for movies we haven't checked (a plain details call each, ~20 per second). Safe to re-run; stops at the deadline. */
export async function backfillCollectionIds(db: SyncDb, ids: number[], deadline = Infinity, concurrency = 4): Promise<{ checked: number; inSeries: number; failed: number }> {
  let checked = 0;
  let inSeries = 0;
  let failed = 0;
  for (let i = 0; i < ids.length && Date.now() < deadline; i += concurrency) {
    const chunk = ids.slice(i, i + concurrency);
    const res = await Promise.allSettled(
      chunk.map(async (id) => {
        let cid: number | null;
        try {
          cid = await tmdb.getMovieCollectionId(id);
        } catch (err) {
          if (!(err instanceof tmdb.TmdbError && err.status === 404)) throw err;
          cid = null;
        }
        await db.update(movies).set({ collectionId: cid, collectionCheckedAt: new Date() }).where(eq(movies.tmdbId, id));
        return cid;
      }),
    );
    for (const r of res) {
      if (r.status === "fulfilled") {
        checked++;
        if (r.value !== null) inSeries++;
      } else failed++;
    }
  }
  return { checked, inSeries, failed };
}

export interface CollectionsSummary {
  refreshed: number;
  failed: number;
}

/** The sync step: refresh the stored collections (the movie page's series row). No notifications: series alerts were removed. */
export async function runCollectionsSync(db: SyncDb, opts: { deadline: number }): Promise<CollectionsSummary> {
  return refreshCollections(db, opts.deadline);
}

export type { CollectionPart };
