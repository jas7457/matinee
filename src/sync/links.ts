/**
 * Direct "watch it here" links from the Streaming Availability API (Movie of the Night).
 * The free plan allows 1,000 calls PER MONTH, so this step spends a daily allowance of it (see dailyAllowance) and
 * tracks the real usage from the API's quota headers. Where the calls go, in this order (see PLAN.md, "Direct watch links"):
 *
 *  1. Catalog sweep, only while a backlog exists (at least `sweepMinBacklog` listed movies of one release year with no
 *     links): pages through all catalogs for that year, most popular first, 20 movies per call (each with ALL its
 *     services), and stops when a page no longer finds enough new movies (one lookup per movie is cheaper then).
 *  2. Per-movie lookups (1 call; a 404 is free): listed movies with no links yet (newest home release first, most popular
 *     first); then movies where TMDB lists a service we have no link for (new services); then, with what's left, a rare
 *     refresh (90 days).
 *  Only movies whose first US release is on or after the release cutoff are considered: older movies (the 2000+ backfill)
 *  keep TMDB's watch page as the link.
 */
import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, lte, notExists, sql } from "drizzle-orm";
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
import { REFERENCE_COUNTRY } from "../lib/countries";
import { COVERED_SERVICE_KEYS, toWatchLinkRows, type WatchLinkRow } from "../lib/watch-links";
import { SYNC_CONFIG as CFG } from "./config";
import { departureCallsThisMonth, departuresReserve } from "./departures";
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

/**
 * Calls to spend today: what's left (minus a reserve) spread over the days until reset, capped. While a `backlog` is
 * being cleared the spread is front-loaded: everything except `steadyPerDay` calls for each remaining day may go today
 * (still capped), so the backlog is cleared in days instead of at the end of the month.
 */
export function dailyAllowance(
  q: SaQuota,
  now: Date,
  opts: { reserve: number; cap: number; steadyPerDay?: number },
  backlog = false,
): number {
  const e = effectiveQuota(q, now);
  const spare = e.granted - e.used - opts.reserve;
  if (spare <= 0) return 0;
  const days = daysUntilReset(e.reset, now);
  const even = Math.floor(spare / days);
  const front = backlog ? spare - (opts.steadyPerDay ?? 0) * (days - 1) : 0;
  return Math.max(0, Math.min(opts.cap, Math.max(even, front)));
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
    private opts: { reserve: number; cap: number; steadyPerDay?: number; backlog?: boolean } = CFG.links,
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
      this.day = { date, usedAtStart, allowance: dailyAllowance({ ...e, used: usedAtStart }, this.now, this.opts, this.opts.backlog), reset: e.reset };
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

interface SweepState {
  /** Year being swept (null = none in progress). */
  year: number | null;
  cursor: string | null;
  pages: number;
  /** New (listed, no links yet) movies found by each page of this year's sweep. */
  yields: number[];
  /** Year → ISO time its sweep ended (not repeated for `sweepRetryDays`). */
  finished: Record<string, string>;
  /** Year → cursor where a sweep stopped for low yield, so the next sweep of that year continues there instead of re-reading the top. */
  resume?: Record<string, string>;
}

// ── selection (SQL + pure rules) ────────────────────────────────────────────

/** A movie's first US release (theatrical, digital or physical; falls back to the home date). Older movies get no links. */
const firstUsRelease = sql`coalesce(least(${movies.usTheatricalDate}, ${movies.usDigitalDate}, ${movies.usPhysicalDate}), ${movies.homeReleaseDate})`;
const recentEnough = () => sql`${firstUsRelease} >= ${CFG.releaseCutoff}::date`;

/** Listed, recent, and never asked about. */
const needsLinks = () => and(eq(movies.isListed, true), isNull(movies.linksFetchedAt), recentEnough());

/** New movies first (by home release month), the most popular first within a month. */
const priority = [sql`date_trunc('month', ${movies.homeReleaseDate}) desc nulls last`, sql`${movies.tmdbPopularity} desc nulls last`, sql`${movies.tmdbId} desc`];

/** How many movies without links per first-release year. */
export async function backlogByYear(db: SyncDb): Promise<{ year: number; n: number }[]> {
  const rows = await db
    .select({ year: sql<number>`extract(year from ${firstUsRelease})::int`, n: sql<number>`count(*)::int` })
    .from(movies)
    .where(needsLinks())
    .groupBy(sql`1`);
  return rows.map((r) => ({ year: Number(r.year), n: Number(r.n) }));
}

/**
 * The year to sweep next: the one in progress while it still has a backlog, else the year with the biggest backlog (at
 * least `minBacklog`) whose last sweep is older than `retryDays`. null = nothing worth a sweep.
 */
export function pickSweepYear(
  counts: { year: number; n: number }[],
  st: Pick<SweepState, "year" | "finished">,
  now: Date,
  cfg: { sweepMinBacklog: number; sweepRetryDays: number } = CFG.links,
): number | null {
  const ok = counts.filter((c) => {
    if (c.n < cfg.sweepMinBacklog) return false;
    const done = st.finished[String(c.year)];
    return !done || now.getTime() - new Date(done).getTime() >= cfg.sweepRetryDays * DAY_MS;
  });
  if (st.year !== null && ok.some((c) => c.year === st.year)) return st.year;
  return ok.sort((a, b) => b.n - a.n || b.year - a.year)[0]?.year ?? null;
}

/**
 * Stop a sweep when the last `window` pages each found fewer than `minYield` new movies on average. Until a page has found
 * anything, the top of the list is assumed to be covered already (newest movies are looked up first), so the sweep is only
 * stopped after `warmup` pages without a find.
 */
export function sweepShouldStop(yields: number[], minYield: number, window = 3, warmup: number = CFG.links.sweepWarmupPages): boolean {
  if (!yields.some((y) => y > 0)) return yields.length >= warmup;
  if (yields.length < window) return false;
  const last = yields.slice(-window);
  return last.reduce((a, b) => a + b, 0) / window < minYield;
}

/** Listed movies still without links (priority order). */
function neverFetched(db: SyncDb, limit: number) {
  return db.select({ id: movies.tmdbId }).from(movies).where(needsLinks()).orderBy(...priority).limit(limit);
}

/**
 * Listed movies released lately where TMDB says a service we cover has it, but we hold no link for that service (a service
 * was added after we looked: a much better trigger than the clock). Retried at most every `gapRetryDays`.
 */
function missingAService(db: SyncDb, limit: number, now: Date) {
  const retryBefore = new Date(now.getTime() - CFG.links.gapRetryDays * DAY_MS);
  const recent = new Date(now.getTime() - CFG.links.gapRecentDays * DAY_MS).toISOString().slice(0, 10);
  return db
    .select({ id: movies.tmdbId })
    .from(movies)
    .where(
      and(
        eq(movies.isListed, true),
        recentEnough(),
        isNotNull(movies.linksFetchedAt),
        lte(movies.linksFetchedAt, retryBefore),
        gte(movies.homeReleaseDate, recent),
        exists(
          db
            .select({ one: sql`1` })
            .from(availability)
            .innerJoin(providers, eq(providers.id, availability.providerId))
            .where(
              and(
                eq(availability.movieId, movies.tmdbId),
                eq(availability.country, REFERENCE_COUNTRY), // links are looked up for the reference country only
                inArray(providers.serviceKey, COVERED_SERVICE_KEYS),
                notExists(
                  db
                    .select({ one: sql`1` })
                    .from(watchLinks)
                    .where(and(eq(watchLinks.movieId, movies.tmdbId), eq(watchLinks.country, REFERENCE_COUNTRY), eq(watchLinks.serviceKey, providers.serviceKey))),
                ),
              ),
            ),
        ),
      ),
    )
    .orderBy(...priority)
    .limit(limit);
}

/** Listed recent movies whose links are due for a refresh (oldest first). */
function dueForRefresh(db: SyncDb, limit: number, now: Date) {
  return db
    .select({ id: movies.tmdbId })
    .from(movies)
    .where(and(eq(movies.isListed, true), recentEnough(), isNotNull(movies.linksNextRefreshAt), lte(movies.linksNextRefreshAt, now)))
    .orderBy(asc(movies.linksNextRefreshAt))
    .limit(limit);
}

// ── storing ─────────────────────────────────────────────────────────────────

/** Replace a movie's links with what the API just told us (possibly none) and schedule the next look. */
export async function saveLinks(db: SyncDb, entries: { movieId: number; rows: WatchLinkRow[] }[], now: Date) {
  if (!entries.length) return;
  const nextFor = (hasLinks: boolean) => new Date(now.getTime() + (hasLinks ? CFG.links.refreshDays : CFG.links.emptyRecheckDays) * DAY_MS);
  const values = entries.flatMap((e) =>
    e.rows.map((r) => ({ movieId: e.movieId, country: REFERENCE_COUNTRY, serviceKey: r.serviceKey, type: r.type, link: r.link, videoLink: r.videoLink, fetchedAt: now })),
  );
  await db.transaction(async (tx) => {
    await tx.delete(watchLinks).where(and(inArray(watchLinks.movieId, entries.map((e) => e.movieId)), eq(watchLinks.country, REFERENCE_COUNTRY))); // the links we ask for are the reference country's
    for (let i = 0; i < values.length; i += 500) await tx.insert(watchLinks).values(values.slice(i, i + 500));
    for (const hasLinks of [true, false]) {
      const ids = entries.filter((e) => e.rows.length > 0 === hasLinks).map((e) => e.movieId);
      if (ids.length) await tx.update(movies).set({ linksFetchedAt: now, linksNextRefreshAt: nextFor(hasLinks) }).where(inArray(movies.tmdbId, ids));
    }
  });
}

// ── 1. catalog sweep ────────────────────────────────────────────────────────

async function runSweep(db: SyncDb, budget: LinksBudget, deadline: number, now: Date): Promise<{ calls: number; covered: number; years: number[] }> {
  const st: SweepState = (await getState<SweepState>(db, "links_sweep")) ?? { year: null, cursor: null, pages: 0, yields: [], finished: {} };
  st.finished ??= {};
  st.resume ??= {};
  st.yields ??= [];
  // The sweep may use a share of this run's calls (at least one, which also reveals the quota when it's unknown).
  const cap = Math.max(1, Math.floor(budget.remaining() * CFG.links.sweepShare));
  const catalogs = CFG.links.sweepCatalogs.join(",");
  let calls = 0;
  let covered = 0;
  const years: number[] = [];
  try {
    while (calls < cap && budget.remaining() > 0 && Date.now() < deadline) {
      const year = pickSweepYear(await backlogByYear(db), st, now);
      if (year === null) break;
      if (st.year !== year) Object.assign(st, { year, cursor: st.resume[String(year)] ?? null, pages: 0, yields: [] });
      if (!years.includes(year)) years.push(year);

      let page;
      try {
        page = await searchCatalog(catalogs, { yearMin: year, yearMax: year, orderBy: CFG.links.sweepOrderBy, cursor: st.cursor });
      } catch (err) {
        if (err instanceof SaRateLimitError) throw err;
        // A cursor the API no longer accepts, or a transient error: restart this year next time, but don't block the lookups.
        console.error(`[links] sweep ${year} failed:`, err instanceof Error ? err.message : err);
        delete st.resume[String(year)];
        Object.assign(st, { year: null, cursor: null, pages: 0, yields: [] });
        break;
      }
      budget.observe(saState.quota);
      calls++;

      const byId = new Map<number, SaShow>();
      for (const show of page.shows) {
        const id = showTmdbId(show);
        if (id !== null) byId.set(id, show);
      }
      const ours = byId.size
        ? await db
            .select({ id: movies.tmdbId, listed: movies.isListed, fetched: movies.linksFetchedAt })
            .from(movies)
            .where(inArray(movies.tmdbId, [...byId.keys()]))
        : [];
      await saveLinks(db, ours.map((m) => ({ movieId: m.id, rows: toWatchLinkRows(byId.get(m.id)?.streamingOptions?.us) })), now);
      const found = ours.filter((m) => m.listed && !m.fetched).length;
      covered += found;
      st.yields.push(found);
      st.pages++;
      st.cursor = page.nextCursor ?? null;
      const lowYield = sweepShouldStop(st.yields, CFG.links.sweepMinPageYield);
      if (!page.hasMore || !page.nextCursor || st.pages >= CFG.links.sweepMaxPages || lowYield) {
        console.log(`[links] sweep ${year} done after ${st.pages} page(s)`);
        st.finished[String(year)] = now.toISOString();
        if (lowYield && page.hasMore && page.nextCursor) st.resume[String(year)] = page.nextCursor;
        else delete st.resume[String(year)];
        Object.assign(st, { year: null, cursor: null, pages: 0, yields: [] });
      }
      await setState(db, "links_sweep", st);
    }
  } catch (err) {
    await setState(db, "links_sweep", st);
    if (err instanceof SaRateLimitError) {
      console.warn("[links] 429 from Streaming Availability: stopping");
      return { calls, covered, years };
    }
    throw err;
  }
  await setState(db, "links_sweep", st);
  return { calls, covered, years };
}

// ── 2. per-movie lookups ────────────────────────────────────────────────────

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
        let paid = 0;
        results.forEach((res, j) => {
          const id = chunk[j].id;
          attempted.add(id);
          // A 404 costs nothing but is final for now: remember "no links" until the next re-check.
          if (res.status === "fulfilled") {
            const show: SaShow | null = res.value;
            if (show) paid++;
            entries.push({ movieId: id, rows: show ? toWatchLinkRows(show.streamingOptions?.us) : [] });
          } else if (res.reason instanceof SaRateLimitError) stop = true;
          else {
            failed.push(id);
            console.error(`[links] movie ${id} failed:`, res.reason instanceof SaError ? res.reason.message : res.reason);
          }
        });
        // Only answered lookups count against the quota (404s are free); the headers correct any drift.
        budget.observe(saState.quota, paid + failed.length);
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
  /** API calls that counted against the quota this run (sweep pages + answered lookups). */
  calls: number;
  backlog: number;
  sweepCalls: number;
  sweepCovered: number;
  sweepYears: number[];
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
  const empty = { allowance: 0, calls: 0, backlog: 0, sweepCalls: 0, sweepCovered: 0, sweepYears: [], moviesFetched: 0, quota: saState.quota, elapsedMs: 0 };
  if (!saConfigured()) return { ...empty, skipped: "STREAMING_AVAILABILITY_API_KEY not set" };

  const storedQuota = await getState<SaQuota>(db, "sa_quota");
  const day = await getState<DayState>(db, "sa_day");
  const backlog = (await backlogByYear(db)).reduce((a, c) => a + c.n, 0);
  // The departure alerts' sweep (src/sync/departures.ts) keeps what is still unspent of its monthly calls: never plan to use them.
  const reserve = CFG.links.reserve + departuresReserve(await departureCallsThisMonth(db, now));
  const budget = new LinksBudget(
    day,
    now,
    opts.maxCalls ?? Infinity,
    { ...CFG.links, reserve, backlog: backlog >= CFG.links.sweepMinBacklog },
    storedQuota,
    !!opts.ignoreDailyAllowance,
  );
  if (storedQuota && !saState.quota) saState.quota = storedQuota;
  const persist = async () => {
    if (saState.quota) await setState(db, "sa_quota", saState.quota);
    if (budget.state) await setState(db, "sa_day", budget.state);
  };

  let sweep = { calls: 0, covered: 0, years: [] as number[] };
  let per = { calls: 0, fetched: 0 };
  try {
    if (backlog >= CFG.links.sweepMinBacklog) {
      sweep = await runSweep(db, budget, deadline, now);
      await persist();
    }
    per = await runPerMovie(db, budget, deadline, now);
  } finally {
    await persist();
  }
  const summary: LinksSummary = {
    allowance: budget.state?.allowance ?? 0,
    calls: budget.calls,
    backlog,
    sweepCalls: sweep.calls,
    sweepCovered: sweep.covered,
    sweepYears: sweep.years,
    moviesFetched: per.fetched,
    quota: saState.quota,
    elapsedMs: Date.now() - t0,
  };
  console.log(`[links] ${JSON.stringify(summary)}`);
  return summary;
}
