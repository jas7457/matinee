/**
 * Movie series (TMDB collections), a step of the daily sync:
 *
 *  1. refreshCollections: `/collection/{id}` once per collection that any movie of ours belongs to (`movies.collection_id`, read from the
 *     details call syncMovie already makes), stored compactly in `collections`; refreshed weekly (COLLECTION_REFRESH_DAYS). Collections
 *     with a movie on someone's shelf go first.
 *  2. backfillCollectionIds: a targeted one-off / catch-up for movies whose `belongs_to_collection` we haven't read yet (saved movies,
 *     then upcoming, then 2024+), with a plain `/movie/{id}` per movie. Everything else is filled by the normal tiered re-check.
 *  3. notifySeriesNewParts / notifySeriesArrivals: tell people who watched a movie of a series when a new part is announced
 *     (`series_new_part`) and when it arrives in theaters / on streaming (`series_part_arrived`). One per user and movie and type
 *     (`notifications_unique`), so reruns never double-notify.
 */
import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { availability, collections, movies, notifications, providers, services, userTitles, type CollectionPart, type SeriesArrivedPayload, type SeriesNewPartPayload } from "../db/schema";
import { announceWhen, isAnnounceable, isNewPartFor, mergeParts, parseCollection, seriesName, type RawCollection } from "../lib/collections";
import { todayUS } from "../lib/format";
import { enabledRows } from "../lib/notification-prefs";
import * as tmdb from "../lib/tmdb";
import type { SyncDb } from "./run";

export const COLLECTION_REFRESH_DAYS = 7;
/** Most collections one sync run refreshes. */
export const COLLECTIONS_PER_RUN = 400;
const WATCH_RECHECK_MS = 20 * 3_600_000;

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
    when ${movies.inTheaters} or ${movies.upcomingTheatricalDate} > ${today} or ${movies.upcomingHomeDate} > ${today} then 1
    when ${movies.firstUsReleaseDate} >= '2024-01-01' and ${movies.isListed} then 2
    when ${movies.isListed} then 3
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

// ── notifications ────────────────────────────────────────────────────────────

type Candidate = { userId: string; part: CollectionPart; collectionId: number; collectionName: string };

/** Who should hear about which announceable part: people with a Watched movie of the series that came out before it, and no shelf entry for the part yet. */
export async function newPartCandidates(db: SyncDb, now = new Date()): Promise<Candidate[]> {
  const today = todayUS(now);
  const cols = (await db.select().from(collections)).filter((c) => c.parts.some((p) => isAnnounceable(p, today)));
  if (!cols.length) return [];
  const colById = new Map(cols.map((c) => [c.id, c]));
  const watchers = await db
    .select({
      userId: userTitles.userId,
      tmdbId: userTitles.tmdbId,
      collectionId: movies.collectionId,
      first: movies.firstUsReleaseDate,
      watchedAt: sql<Date>`coalesce(${userTitles.watchedAt}, ${userTitles.statusChangedAt})`,
    })
    .from(userTitles)
    .innerJoin(movies, eq(movies.tmdbId, userTitles.tmdbId))
    .where(and(eq(userTitles.mediaType, "movie"), eq(userTitles.status, "watched"), inArray(movies.collectionId, cols.map((c) => c.id))));
  if (!watchers.length) return [];

  const byUserCol = new Map<string, { id: number; date: string | null; watchedOn: string }[]>();
  for (const w of watchers) {
    const col = colById.get(w.collectionId!)!;
    const date = col.parts.find((p) => p.id === w.tmdbId)?.date ?? w.first ?? null;
    const k = `${w.userId}|${w.collectionId}`;
    (byUserCol.get(k) ?? byUserCol.set(k, []).get(k)!).push({ id: w.tmdbId, date, watchedOn: todayUS(new Date(w.watchedAt)) });
  }
  const partIds = [...new Set(cols.flatMap((c) => c.parts.filter((p) => isAnnounceable(p, today)).map((p) => p.id)))];
  const userIds = [...new Set(watchers.map((w) => w.userId))];
  const shelved = new Set(
    (await db.select({ u: userTitles.userId, t: userTitles.tmdbId }).from(userTitles).where(and(eq(userTitles.mediaType, "movie"), inArray(userTitles.userId, userIds), inArray(userTitles.tmdbId, partIds)))).map((r) => `${r.u}|${r.t}`),
  );
  const out: Candidate[] = [];
  for (const [k, watched] of byUserCol) {
    const [userId, cid] = k.split("|");
    const col = colById.get(Number(cid))!;
    for (const part of col.parts) {
      if (!isAnnounceable(part, today) || shelved.has(`${userId}|${part.id}`) || !isNewPartFor(part, watched)) continue;
      out.push({ userId, part, collectionId: col.id, collectionName: col.name });
    }
  }
  return out;
}

async function syncAll(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, ids: number[], deadline: number) {
  for (let i = 0; i < ids.length && Date.now() < deadline; i += 4) {
    await Promise.allSettled(ids.slice(i, i + 4).map((id) => sync(db, id).catch((err) => console.error(`series part ${id} failed:`, err instanceof Error ? err.message : err))));
  }
}

/** Create the "new part announced" notifications. Parts we have no movie row for are fetched first (so the notice can say "in theaters Nov 4"). Returns how many were created. */
export async function notifySeriesNewParts(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, opts: { deadline?: number; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const today = todayUS(now);
  const candidates = await newPartCandidates(db, now);
  if (!candidates.length) return 0;
  // Skip what is already notified (cheap, and keeps us from fetching movies for nothing).
  const partIds = [...new Set(candidates.map((c) => c.part.id))];
  const done = new Set(
    (await db.select({ u: notifications.userId, t: notifications.tmdbId }).from(notifications).where(and(eq(notifications.type, "series_new_part"), inArray(notifications.tmdbId, partIds)))).map((r) => `${r.u}|${r.t}`),
  );
  const todo = candidates.filter((c) => !done.has(`${c.userId}|${c.part.id}`));
  if (!todo.length) return 0;
  const ids = [...new Set(todo.map((c) => c.part.id))];
  const have = new Set((await db.select({ id: movies.tmdbId }).from(movies).where(inArray(movies.tmdbId, ids))).map((r) => r.id));
  await syncAll(db, sync, ids.filter((id) => !have.has(id)).slice(0, 40), opts.deadline ?? Infinity);

  const rows = await db
    .select({ id: movies.tmdbId, theatrical: movies.usTheatricalDate, home: movies.upcomingHomeDate, service: movies.upcomingHomeService, adult: movies.adult, poster: movies.posterPath, title: movies.title })
    .from(movies)
    .where(inArray(movies.tmdbId, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const svcKeys = [...new Set(rows.map((r) => r.service).filter((s): s is string => !!s))];
  const svcNames = new Map(svcKeys.length ? (await db.select({ key: services.key, name: services.name }).from(services).where(inArray(services.key, svcKeys))).map((s) => [s.key, s.name]) : []);

  const values = todo.flatMap((c) => {
    const m = byId.get(c.part.id);
    if (m?.adult) return [];
    const when = announceWhen(c.part, m ? { usTheatricalDate: m.theatrical, upcomingHomeDate: m.home, upcomingHomeService: m.service } : null, today, m?.service ? (svcNames.get(m.service) ?? null) : null);
    const payload: SeriesNewPartPayload = { title: m?.title ?? c.part.title, posterPath: m?.poster ?? c.part.poster, series: seriesName(c.collectionName), ...when };
    return [{ userId: c.userId, type: "series_new_part" as const, tmdbId: c.part.id, payload, createdAt: now }];
  });
  const wanted = await enabledRows(db, values, "series_new_part"); // the user's global toggle
  if (!wanted.length) return 0;
  const created = await db.insert(notifications).values(wanted).onConflictDoNothing().returning({ id: notifications.id });
  return created.length;
}

/** Parts someone was told about (still ahead then) that nobody has been told arrived yet, and that the user hasn't shelved (then the Want-to-watch flow covers them). */
async function pendingArrivals(db: SyncDb) {
  return db
    .select({ userId: notifications.userId, tmdbId: notifications.tmdbId, payload: notifications.payload })
    .from(notifications)
    .where(
      and(
        eq(notifications.type, "series_new_part"),
        sql`${notifications.payload}->>'kind' in ('theaters', 'home', 'coming')`,
        isNotNull(notifications.tmdbId),
        sql`not exists (select 1 from notifications a where a.user_id = ${notifications.userId} and a.type = 'series_part_arrived' and a.media_type = 'movie' and a.tmdb_id = ${notifications.tmdbId})`,
        sql`not exists (select 1 from user_titles ut where ut.user_id = ${notifications.userId} and ut.media_type = 'movie' and ut.tmdb_id = ${notifications.tmdbId})`,
      ),
    );
}

/** Re-fetch announced parts we're still waiting on (about once a day each), so their dates and availability stay current. */
export async function refreshPendingParts(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, deadline: number, now = new Date()): Promise<number> {
  const pending = [...new Set((await pendingArrivals(db)).map((p) => p.tmdbId!))];
  if (!pending.length) return 0;
  const fresh = new Set(
    (await db.select({ id: movies.tmdbId }).from(movies).where(and(inArray(movies.tmdbId, pending), sql`${movies.detailsFetchedAt} > ${new Date(now.getTime() - WATCH_RECHECK_MS)}`))).map((r) => r.id),
  );
  const due = pending.filter((id) => !fresh.has(id)).slice(0, 100);
  await syncAll(db, sync, due, deadline);
  return due.length;
}

/** "In theaters" or "streaming" (whichever comes first), "digital" (a digital date only): the new part is here. Returns how many notifications were created. */
export async function notifySeriesArrivals(db: SyncDb, now = new Date()): Promise<number> {
  const today = todayUS(now);
  const pending = await pendingArrivals(db);
  if (!pending.length) return 0;
  const ids = [...new Set(pending.map((p) => p.tmdbId!))];
  const rows = await db
    .select({ id: movies.tmdbId, theatrical: movies.usTheatricalDate, digital: movies.usDigitalDate, available: movies.isAvailable, adult: movies.adult })
    .from(movies)
    .where(inArray(movies.tmdbId, ids));
  const kindOf = new Map<number, SeriesArrivedPayload["kind"]>();
  for (const r of rows) {
    if (r.adult) continue;
    if (r.theatrical && r.theatrical <= today) kindOf.set(r.id, "theaters");
    else if (r.available) kindOf.set(r.id, "streaming");
    else if (r.digital && r.digital <= today) kindOf.set(r.id, "digital");
  }
  const arrived = ids.filter((id) => kindOf.has(id));
  if (!arrived.length) return 0;
  const offers = await db
    .select({ movieId: availability.movieId, type: availability.type, name: sql<string>`coalesce(${services.name}, ${providers.name})`, order: sql<number>`coalesce(${services.sortOrder}, 1000)` })
    .from(availability)
    .innerJoin(providers, eq(providers.id, availability.providerId))
    .leftJoin(services, eq(services.key, providers.serviceKey))
    .where(inArray(availability.movieId, arrived));
  const rank = (t: string) => (t === "flatrate" ? 0 : t === "free" || t === "ads" ? 1 : t === "rent" ? 2 : 3);
  const svcBy = new Map<number, string[]>();
  for (const o of [...offers].sort((a, b) => rank(a.type) - rank(b.type) || a.order - b.order || a.name.localeCompare(b.name))) {
    const list = svcBy.get(o.movieId) ?? svcBy.set(o.movieId, []).get(o.movieId)!;
    if (!list.includes(o.name)) list.push(o.name);
  }
  const values = pending
    .filter((p) => kindOf.has(p.tmdbId!))
    .map((p) => {
      const was = p.payload as SeriesNewPartPayload;
      const kind = kindOf.get(p.tmdbId!)!;
      const payload: SeriesArrivedPayload = { title: was.title, posterPath: was.posterPath, series: was.series, kind, services: kind === "theaters" ? [] : (svcBy.get(p.tmdbId!) ?? []).slice(0, 6) };
      return { userId: p.userId, type: "series_part_arrived" as const, tmdbId: p.tmdbId!, payload, createdAt: now };
    });
  const wanted = await enabledRows(db, values, "series_part_arrived"); // the user's global toggle
  if (!wanted.length) return 0;
  const created = await db.insert(notifications).values(wanted).onConflictDoNothing().returning({ id: notifications.id });
  return created.length;
}

export interface CollectionsSummary {
  refreshed: number;
  failed: number;
  announced: number;
  arrived: number;
}

/** The sync step: refresh collections, then announce new parts and arrivals. */
export async function runCollectionsSync(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, opts: { deadline: number }): Promise<CollectionsSummary> {
  const { refreshed, failed } = await refreshCollections(db, opts.deadline);
  const announced = await notifySeriesNewParts(db, sync, { deadline: opts.deadline });
  await refreshPendingParts(db, sync, opts.deadline);
  const arrived = await notifySeriesArrivals(db);
  return { refreshed, failed, announced, arrived };
}

export type { CollectionPart };
