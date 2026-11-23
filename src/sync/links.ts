/**
 * Direct "watch it here" links from the Streaming Availability API (Movie of the Night).
 * The free plan allows 1,000 calls PER MONTH, so this step spends a small daily allowance
 * (see dailyAllowance) and tracks the real usage from the API's quota headers.
 *
 *  1. Bulk pass (at most weekly): page through the big subscription catalogs (20 movies per call, each with ALL
 *     its streaming options) and store links for any movie we know.
 *  2. Per-movie lookups (1 call each) for listed movies with no links yet, newest home release first; then movies
 *     where TMDB lists a service we have no link for; then refresh old ones.
 */
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, lte, notExists, sql } from "drizzle-orm";
import { availability, movies, providers, syncState, watchLinks } from "../db/schema";
import {
  getMovieLinks,
  saConfigured,
  saState,
  SaError,
  SaRateLimitError,
  searchCatalog,
  showTmdbId,
  type SaQuota,
  type SaShow,
} from "../lib/streaming-availability";
import { COVERED_SERVICE_KEYS, toWatchLinkRows, type WatchLinkRow } from "../lib/watch-links";
import { SYNC_CONFIG as CFG } from "./config";
import type { SyncDb } from "./run";

const DAY_MS = 86_400_000;

// ── budget math (pure) ──────────────────────────────────────────────────────

/** Whole days from now until the quota resets (at least 1). */
export function daysUntilReset(resetIso: string, now: Date): number {
  const ms = new Date(resetIso).getTime() - now.getTime();
  return Math.max(1, Math.ceil(ms / DAY_MS));
}

/** The quota as it is now: when the reset date has passed, a new month has started (nothing used yet). */
export function effectiveQuota(q: SaQuota, now: Date): SaQuota {
  let reset = new Date(q.reset);
  if (reset.getTime() > now.getTime()) return q;
  while (reset.getTime() <= now.getTime()) reset = new Date(Date.UTC(reset.getUTCFullYear(), reset.getUTCMonth() + 1, reset.getUTCDate()));
  return { granted: q.granted, used: 0, reset: reset.toISOString() };
}

/** Calls to spend today: what's left (minus a reserve) spread over the days until reset, capped. */
export function dailyAllowance(q: SaQuota, now: Date, opts: { reserve: number; cap: number }): number {
  const e = effectiveQuota(q, now);
  const spare = e.granted - e.used - opts.reserve;
  if (spare <= 0) return 0;
  return Math.max(0, Math.min(opts.cap, Math.floor(spare / daysUntilReset(e.reset, now))));
}

interface DayState {
  date: string;
  usedAtStart: number;
  allowance: number;
  reset: string;
}

/** Tracks how much of today's allowance is left, from the quota headers of the API itself. */
export class LinksBudget {
  private day: DayState | null;
  private callsThisRun = 0;
  private used: number | null = null;
  private granted = 1000;
  constructor(
    day: DayState | null,
    private now: Date,
    private maxCalls: number,
    private opts: { reserve: number; cap: number } = CFG.links,
    quota: SaQuota | null = null,
    /** Manual backfill: ignore today's allowance (maxCalls and the monthly reserve still apply). */
    private ignoreDaily = false,
  ) {
    this.day = day;
    if (quota) this.observe(quota, 0);
  }

  /** Call after every API request (with the quota from its headers). */
  observe(quota: SaQuota | null, callsMade = 1) {
    this.callsThisRun += callsMade;
    if (!quota) return;
    const e = effectiveQuota(quota, this.now);
    const date = this.now.toISOString().slice(0, 10);
    // A new day, a new month (usage dropped), or first sight of the quota: fix today's allowance.
    if (!this.day || this.day.date !== date || this.day.reset !== e.reset || e.used < this.day.usedAtStart) {
      const usedAtStart = Math.max(0, e.used - this.callsThisRun);
      this.day = { date, usedAtStart, allowance: dailyAllowance({ ...e, used: usedAtStart }, this.now, this.opts), reset: e.reset };
    }
    this.used = e.used;
    this.granted = e.granted;
  }

  get state() {
    return this.day;
  }

  /** Calls we may still make now (0 = stop). One probe call is allowed while the quota is still unknown. */
  remaining(): number {
    if (!this.day || this.used === null) return Math.max(0, Math.min(this.maxCalls, 1) - this.callsThisRun);
    const todayLeft = this.ignoreDaily ? Infinity : this.day.allowance - (this.used - this.day.usedAtStart);
    const monthLeft = this.granted - this.used - this.opts.reserve;
    return Math.max(0, Math.min(todayLeft, monthLeft, this.maxCalls - this.callsThisRun));
  }
  get calls() {
    return this.callsThisRun;
  }
}

// ── state ───────────────────────────────────────────────────────────────────

async function getState<T>(db: SyncDb, key: string): Promise<T | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key));
  return (row?.value as T) ?? null;
}
async function setState(db: SyncDb, key: string, value: unknown) {
  await db
    .insert(syncState)
    .values({ key, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}

interface BulkState {
  startedAt: string;
  finishedAt: string | null;
  catalogIdx: number;
  cursor: string | null;
  pages: number;
  stats: { calls: number; shows: number; matched: number };
}

// ── storing ─────────────────────────────────────────────────────────────────

/** Replace a movie's links with what the API just told us (possibly none) and schedule the next refresh. */
async function saveLinks(db: SyncDb, entries: { movieId: number; rows: WatchLinkRow[] }[], now: Date) {
  if (!entries.length) return;
  const ids = entries.map((e) => e.movieId);
  const next = new Date(now.getTime() + CFG.links.refreshDays * DAY_MS);
  const values = entries.flatMap((e) =>
    e.rows.map((r) => ({ movieId: e.movieId, serviceKey: r.serviceKey, type: r.type, link: r.link, videoLink: r.videoLink, fetchedAt: now })),
  );
  await db.transaction(async (tx) => {
    await tx.delete(watchLinks).where(inArray(watchLinks.movieId, ids));
    for (let i = 0; i < values.length; i += 500) await tx.insert(watchLinks).values(values.slice(i, i + 500));
    await tx.update(movies).set({ linksFetchedAt: now, linksNextRefreshAt: next }).where(inArray(movies.tmdbId, ids));
  });
}

// ── 1. bulk pass ────────────────────────────────────────────────────────────

async function runBulk(db: SyncDb, budget: LinksBudget, deadline: number, now: Date): Promise<{ calls: number; matched: number; done: boolean }> {
  let st = await getState<BulkState>(db, "links_bulk");
  const due = !st || (st.finishedAt !== null && now.getTime() - new Date(st.finishedAt).getTime() >= CFG.links.bulkEveryDays * DAY_MS);
  if (!due && st?.finishedAt) return { calls: 0, matched: 0, done: true };
  if (!st || st.finishedAt) {
    st = { startedAt: now.toISOString(), finishedAt: null, catalogIdx: 0, cursor: null, pages: 0, stats: { calls: 0, shows: 0, matched: 0 } };
  }
  // The bulk pass may use a share of the run's allowance (at least one call, which also reveals the quota).
  const capNow = () => Math.max(1, Math.floor((budget.remaining() + calls) * CFG.links.bulkShare));

  const known = new Set((await db.select({ id: movies.tmdbId }).from(movies)).map((r) => r.id));
  const yearMin = Number(CFG.releaseCutoff.slice(0, 4));
  let calls = 0;
  let matched = 0;
  const catalogs = CFG.links.bulkCatalogs;
  try {
    while (st.catalogIdx < catalogs.length && calls < capNow() && budget.remaining() > 0 && Date.now() < deadline) {
      const catalog = catalogs[st.catalogIdx];
      const page = await searchCatalog(catalog, { yearMin, cursor: st.cursor });
      budget.observe(saState.quota);
      calls++;
      st.stats.calls++;
      const entries: { movieId: number; rows: WatchLinkRow[] }[] = [];
      for (const show of page.shows) {
        const id = showTmdbId(show);
        st.stats.shows++;
        if (id === null || !known.has(id)) continue;
        entries.push({ movieId: id, rows: toWatchLinkRows(show.streamingOptions?.us) });
      }
      await saveLinks(db, entries, now);
      matched += entries.length;
      st.stats.matched += entries.length;
      st.pages++;
      if (!page.hasMore || !page.nextCursor || st.pages >= CFG.links.bulkMaxPages) {
        console.log(`[links] bulk ${catalog}: ${st.pages} page(s)`);
        st.catalogIdx++;
        st.cursor = null;
        st.pages = 0;
      } else {
        st.cursor = page.nextCursor;
      }
      await setState(db, "links_bulk", st);
    }
  } catch (err) {
    await setState(db, "links_bulk", st);
    if (err instanceof SaRateLimitError) {
      console.warn("[links] 429 from Streaming Availability: stopping");
      return { calls, matched, done: false };
    }
    throw err;
  }
  const done = st.catalogIdx >= catalogs.length;
  if (done) st.finishedAt = new Date().toISOString();
  await setState(db, "links_bulk", st);
  return { calls, matched, done };
}

// ── 2. per-movie lookups ────────────────────────────────────────────────────

const newestFirst = [sql`${movies.homeReleaseDate} desc nulls last`, desc(movies.tmdbId)];

/** Listed movies still without links, newest home release first. */
function neverFetched(db: SyncDb, limit: number) {
  return db
    .select({ id: movies.tmdbId })
    .from(movies)
    .where(and(eq(movies.isListed, true), isNull(movies.linksFetchedAt)))
    .orderBy(...newestFirst)
    .limit(limit);
}

/** Listed movies where TMDB says a service we cover has it, but we hold no link for that service. */
function missingAService(db: SyncDb, limit: number, now: Date) {
  const retryBefore = new Date(now.getTime() - CFG.links.gapRetryDays * DAY_MS);
  return db
    .select({ id: movies.tmdbId })
    .from(movies)
    .where(
      and(
        eq(movies.isListed, true),
        isNotNull(movies.linksFetchedAt),
        lte(movies.linksFetchedAt, retryBefore),
        exists(
          db
            .select({ one: sql`1` })
            .from(availability)
            .innerJoin(providers, eq(providers.id, availability.providerId))
            .where(
              and(
                eq(availability.movieId, movies.tmdbId),
                inArray(providers.serviceKey, COVERED_SERVICE_KEYS),
                notExists(
                  db
                    .select({ one: sql`1` })
                    .from(watchLinks)
                    .where(and(eq(watchLinks.movieId, movies.tmdbId), eq(watchLinks.serviceKey, providers.serviceKey))),
                ),
              ),
            ),
        ),
      ),
    )
    .orderBy(...newestFirst)
    .limit(limit);
}

/** Listed movies whose links are due for a refresh (oldest first). */
function dueForRefresh(db: SyncDb, limit: number, now: Date) {
  return db
    .select({ id: movies.tmdbId })
    .from(movies)
    .where(and(eq(movies.isListed, true), isNotNull(movies.linksNextRefreshAt), lte(movies.linksNextRefreshAt, now)))
    .orderBy(asc(movies.linksNextRefreshAt))
    .limit(limit);
}

async function runPerMovie(db: SyncDb, budget: LinksBudget, deadline: number, now: Date): Promise<{ calls: number; fetched: number }> {
  let calls = 0;
  let fetched = 0;
  const tiers = [neverFetched, missingAService, dueForRefresh] as const;
  const attempted = new Set<number>();
  for (const tier of tiers) {
    while (budget.remaining() > 0 && Date.now() < deadline) {
      const want = Math.min(budget.remaining(), CFG.links.concurrency * 5);
      const rows = (await tier(db, want + attempted.size, now)).filter((r) => !attempted.has(r.id)).slice(0, want);
      if (!rows.length) break;
      for (let i = 0; i < rows.length && budget.remaining() > 0 && Date.now() < deadline; ) {
        const chunk = rows.slice(i, i + Math.min(CFG.links.concurrency, budget.remaining()));
        i += chunk.length;
        const results = await Promise.allSettled(chunk.map((r) => getMovieLinks(r.id)));
        const entries: { movieId: number; rows: WatchLinkRow[] }[] = [];
        const failed: number[] = [];
        let stop = false;
        results.forEach((res, j) => {
          const id = chunk[j].id;
          attempted.add(id);
          // A 404 costs nothing but is final for now: remember "no links" until the next refresh.
          if (res.status === "fulfilled") {
            const show: SaShow | null = res.value;
            entries.push({ movieId: id, rows: show ? toWatchLinkRows(show.streamingOptions?.us) : [] });
          } else if (res.reason instanceof SaRateLimitError) stop = true;
          else {
            failed.push(id);
            console.error(`[links] movie ${id} failed:`, res.reason instanceof SaError ? res.reason.message : res.reason);
          }
        });
        budget.observe(saState.quota, chunk.length);
        calls += chunk.length;
        await saveLinks(db, entries, now);
        // Back off a failing movie (retry in 2 days via the refresh tier) so it can't eat quota every run.
        if (failed.length)
          await db
            .update(movies)
            .set({ linksNextRefreshAt: new Date(now.getTime() + 2 * DAY_MS), linksFetchedAt: sql`coalesce(${movies.linksFetchedAt}, ${now.toISOString()}::timestamptz)` })
            .where(inArray(movies.tmdbId, failed));
        fetched += entries.length;
        if (stop) {
          console.warn("[links] 429 from Streaming Availability: stopping");
          return { calls, fetched };
        }
      }
    }
  }
  return { calls, fetched };
}

// ── driver ──────────────────────────────────────────────────────────────────

export interface LinksSummary {
  skipped?: string;
  allowance: number;
  calls: number;
  bulkCalls: number;
  bulkMatched: number;
  bulkDone: boolean;
  moviesFetched: number;
  quota: SaQuota | null;
  elapsedMs: number;
}

/**
 * Spend today's allowance on direct links. `maxCalls` caps this run's calls; with `ignoreDailyAllowance` (manual
 * backfills) it replaces the daily allowance, though the monthly reserve is still kept.
 */
export async function runLinksSync(
  db: SyncDb,
  opts: { deadline?: number; maxCalls?: number; ignoreDailyAllowance?: boolean; now?: Date } = {},
): Promise<LinksSummary> {
  const t0 = Date.now();
  const now = opts.now ?? new Date();
  const deadline = opts.deadline ?? t0 + CFG.runBudgetMs;
  const empty = { allowance: 0, calls: 0, bulkCalls: 0, bulkMatched: 0, bulkDone: false, moviesFetched: 0, quota: saState.quota, elapsedMs: 0 };
  if (!saConfigured()) return { ...empty, skipped: "STREAMING_AVAILABILITY_API_KEY not set" };

  const storedQuota = await getState<SaQuota>(db, "sa_quota");
  const day = await getState<DayState>(db, "sa_day");
  const budget = new LinksBudget(day, now, opts.maxCalls ?? Infinity, CFG.links, storedQuota, !!opts.ignoreDailyAllowance);
  if (storedQuota && !saState.quota) saState.quota = storedQuota;
  const persist = async () => {
    if (saState.quota) await setState(db, "sa_quota", saState.quota);
    if (budget.state) await setState(db, "sa_day", budget.state);
  };

  let bulk = { calls: 0, matched: 0, done: false };
  let per = { calls: 0, fetched: 0 };
  try {
    bulk = await runBulk(db, budget, deadline, now);
    await persist();
    per = await runPerMovie(db, budget, deadline, now);
  } finally {
    await persist();
  }
  const summary: LinksSummary = {
    allowance: budget.state?.allowance ?? 0,
    calls: budget.calls,
    bulkCalls: bulk.calls,
    bulkMatched: bulk.matched,
    bulkDone: bulk.done,
    moviesFetched: per.fetched,
    quota: saState.quota,
    elapsedMs: Date.now() - t0,
  };
  console.log(`[links] ${JSON.stringify(summary)}`);
  return summary;
}
