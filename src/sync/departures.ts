/**
 * Streaming departure alerts: "<title> leaves Netflix Fri, Dec 12", 7 days ahead, for titles on someone's Want to watch / Watching shelf.
 *
 * Source: Streaming Availability API v4 `GET /changes?change_type=expiring` (the only place with "leaving on" dates; TMDB / JustWatch have none).
 * It shares the links step's quota (1,000 calls per month on the free plan), so:
 *  - the sweep runs every 3 days, reads at most 8 pages (25 changes each, oldest departure first; paid services before free ones, movies before
 *    series; show-level only in v1) over the window "now + 1 day to now + 12 days" (it stops reading once it is past day 10), and spends at most `SYNC_CONFIG.departures.monthlyCalls` (80) calls a month (counted in `sync_state` key `departures`);
 *  - the links step keeps that much of the quota for us (`departuresReserve`: its reserve grows by what is still unspent of the 80);
 *  - it asks only for the catalogs (services) the people waiting for titles actually saved: a `.subscription` suffix keeps Prime add-on channels out.
 * Only changes for titles that are on somebody's shelf are stored (`title_departures`): the `changes` page carries each show's TMDB id.
 *
 * Dates: the API's `timestamp` is a local midnight of some zone (Netflix / Prime 08:00Z, Peacock about 10:00Z, the rest about 05:00Z), so `leaving_on` is
 * the New York date of the timestamp. A date more than a year ahead is a "never" sentinel (Tubi: 2100) and is ignored.
 *
 * Coverage and freshness: we can't tell whether a renewal removes a row, so the notifier only trusts a row if the latest sweep of its kind (movies or
 * shows, paid or free services: four "passes", each its own list of calls, paid ones first) both still reported it (`last_seen_at >= pass.at`) and
 * read far enough to have seen it (`expires_at < pass.to`: the changes come oldest first, so a page that stops at day 5 says nothing about day 6). A pass
 * reads until it is past `noticeDays + everyDays` (10 days: a title leaving in 7 days has always been seen by an earlier sweep) or runs out of pages;
 * with a lot of churn (free services!) it may stop earlier and the notice is then shorter than 7 days instead of nothing. A pass with an error / 429 keeps
 * what it read; a pass that read nothing leaves the older coverage as it was. Coverage older than 10 days is not trusted.
 *
 * Notifier (DB only, every sync run): a user on Want to watch / Watching with a fresh departure 0 to 7 days away on one of their saved services (no saved
 * services = every service, like the browse default) gets one `departure_soon` notification per (title, service, date), if the toggle is on:
 * `dedupe_key` = "<service>-<date>", payload = `{ service, date }` (ids only; names are looked up when rendered). Reruns never double-notify.
 */
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { notifications, syncState, titleDepartures, userSettings, userTitles, type DeparturePayload, type MediaType } from "../db/schema";
import { DEFAULT_COUNTRY, REFERENCE_COUNTRY } from "../lib/countries";
import { addDays, todayUS } from "../lib/format";
import { enabledRows } from "../lib/notification-prefs";
import { getExpiringChanges, saConfigured, saState, SaRateLimitError, type SaChangesPage, type SaQuota } from "../lib/streaming-availability";
import { mapSaService } from "../lib/watch-links";
import { SYNC_CONFIG } from "./config";
import type { SyncDb } from "./run";

const CFG = SYNC_CONFIG.departures;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const DEPARTURES_STATE_KEY = "departures";
/** The notifier trusts a sweep for this long (a few missed sweeps); older data stays silent. */
const MAX_STALE_DAYS = CFG.everyDays * 3 + 1;
/** A pass reads at least this far ahead (days). */
const COVER_DAYS = CFG.noticeDays + CFG.everyDays;

// ── state + quota split ─────────────────────────────────────────────────────

/** What a pass last read: when (rows seen at or after `at` were reported by it) and how far ahead (rows leaving before `to` were all seen). */
export interface Coverage {
  at: string;
  to: string;
}

export interface DeparturesState {
  /** Per pass ("movie:paid", "tv:free", …): the last coverage. */
  passes?: Record<string, Coverage>;
  /** ISO time of the last attempt: the schedule. */
  lastAttempt?: string;
  /** UTC month ("2026-12") `calls` counts. */
  month?: string;
  /** Calls the sweep made this month. */
  calls?: number;
}

async function getState<T>(db: SyncDb, key: string): Promise<T | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key));
  return (row?.value as T) ?? null;
}
async function setState(db: SyncDb, key: string, value: unknown) {
  await db.insert(syncState).values({ key, value }).onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}

const monthOf = (now: Date) => now.toISOString().slice(0, 7);

/** The stored state with the call counter reset when a new (UTC) month has begun: the API's quota resets on the 1st. */
export async function readDeparturesState(db: SyncDb, now: Date): Promise<DeparturesState> {
  const st = (await getState<DeparturesState>(db, DEPARTURES_STATE_KEY)) ?? {};
  return st.month === monthOf(now) ? st : { ...st, month: monthOf(now), calls: 0 };
}

/** Calls the departures sweep has made this month. */
export async function departureCallsThisMonth(db: SyncDb, now: Date): Promise<number> {
  return (await readDeparturesState(db, now)).calls ?? 0;
}

/** What is still unspent of the sweep's monthly calls: the links step must not plan to use it. */
export function departuresReserve(callsThisMonth: number, monthly: number = CFG.monthlyCalls): number {
  return Math.max(0, monthly - callsThisMonth);
}

// ── catalogs (which services to ask the API about) ──────────────────────────

/**
 * Our service key → the API's catalog id. `.subscription` / `.free` keep Prime add-on channels and rent / buy rows out; services that only offer
 * one kind (Netflix, Starz, MUBI, …) use the plain id.
 */
export const DEPARTURE_CATALOGS: Record<string, string> = {
  netflix: "netflix",
  "prime-video": "prime.subscription",
  hulu: "hulu.subscription",
  "disney-plus": "disney.subscription",
  "hbo-max": "hbo.subscription",
  "apple-tv": "apple.subscription",
  "paramount-plus": "paramount.subscription",
  peacock: "peacock.subscription",
  starz: "starz",
  "amc-plus": "amc",
  mubi: "mubi",
  "criterion-channel": "criterion",
  tubi: "tubi.free",
  "roku-channel": "roku.free",
  "pluto-tv": "plutotv.free",
};

/** What people without saved services get (they mean "all services"; the free ad-supported ones churn too much for the call budget). */
export const DEFAULT_DEPARTURE_SERVICES = ["netflix", "prime-video", "hulu", "disney-plus", "hbo-max", "apple-tv", "paramount-plus", "peacock"];

/** The catalogs to read: the saved services of the people with something on Want to watch / Watching, plus the main ones if any of them has none saved. */
export function catalogsFor(users: { services: string[] | null }[]): string[] {
  const keys = new Set<string>();
  for (const u of users) for (const k of u.services?.length ? u.services : DEFAULT_DEPARTURE_SERVICES) keys.add(k);
  return [...new Set([...keys].flatMap((k) => (DEPARTURE_CATALOGS[k] ? [DEPARTURE_CATALOGS[k]] : [])))].sort();
}

/** "paid" = subscription catalogs, "free" = the ad-supported ones (lots of churn: they get their own pass so they can't crowd out the others). */
export type Group = "paid" | "free";
export const groupOf = (serviceKey: string): Group | null => (DEPARTURE_CATALOGS[serviceKey] ? (DEPARTURE_CATALOGS[serviceKey].endsWith(".free") ? "free" : "paid") : null);
const passKey = (mediaType: MediaType, group: Group) => `${mediaType}:${group}`;

const WAITING_SHELVES = ["want_to_watch", "watching"] as const;

async function sweepCatalogs(db: SyncDb): Promise<string[]> {
  const users = await db
    .selectDistinct({ userId: userTitles.userId, services: userSettings.services })
    .from(userTitles)
    .leftJoin(userSettings, eq(userSettings.userId, userTitles.userId))
    .where(inArray(userTitles.status, [...WAITING_SHELVES]));
  return catalogsFor(users);
}

// ── turning a page into rows (pure) ─────────────────────────────────────────

export interface DepartureRow {
  mediaType: MediaType;
  tmdbId: number;
  serviceKey: string;
  optionType: "flatrate" | "free";
  leavingOn: string;
  expiresAt: Date;
}

/** "movie/123" / "tv/456" → the pair we key titles by (null for anything else). */
export function parseTmdbRef(ref: string | undefined | null): { mediaType: MediaType; tmdbId: number } | null {
  const m = /^(movie|tv)\/(\d+)$/.exec(ref ?? "");
  return m ? { mediaType: m[1] as MediaType, tmdbId: Number(m[2]) } : null;
}

/** The day a title is last on a service: the New York date of the API's timestamp (unix seconds). */
export function leavingOn(timestamp: number): string {
  return todayUS(new Date(timestamp * 1000));
}

/**
 * The usable departures of a page: whole titles (no season rows), subscription / free offers of a service we can name (add-on channels are skipped),
 * dated from today to a year ahead. One row per (title, service): the earliest date wins.
 */
export function toDepartures(page: SaChangesPage, now: Date): DepartureRow[] {
  const today = todayUS(now);
  const horizon = now.getTime() + CFG.maxFutureDays * DAY;
  const best = new Map<string, DepartureRow>();
  for (const c of page.changes) {
    if ((c.itemType && c.itemType !== "show") || (c.season !== undefined && c.season !== null)) continue;
    if (c.streamingOptionType !== "subscription" && c.streamingOptionType !== "free") continue;
    if (!c.service?.id || typeof c.timestamp !== "number" || !Number.isFinite(c.timestamp)) continue;
    const at = c.timestamp * 1000;
    if (at > horizon) continue; // "never" sentinel
    const date = leavingOn(c.timestamp);
    if (date < today) continue;
    const ref = parseTmdbRef(c.showId ? page.shows[c.showId]?.tmdbId : undefined);
    const svc = mapSaService({ service: c.service, type: c.streamingOptionType, addon: c.addon });
    if (!ref || !svc || svc.viaAddon || (svc.type !== "flatrate" && svc.type !== "free")) continue;
    const row: DepartureRow = { ...ref, serviceKey: svc.key, optionType: svc.type, leavingOn: date, expiresAt: new Date(at) };
    const id = `${row.mediaType}|${row.tmdbId}|${row.serviceKey}`;
    const cur = best.get(id);
    if (!cur || row.expiresAt < cur.expiresAt) best.set(id, row);
  }
  return [...best.values()];
}

// ── storing ─────────────────────────────────────────────────────────────────

/** The rows whose title is on somebody's Want to watch / Watching shelf. */
async function onShelves(db: SyncDb, rows: DepartureRow[]): Promise<DepartureRow[]> {
  if (!rows.length) return rows;
  const wanted = new Set<string>();
  for (const mediaType of ["movie", "tv"] as const) {
    const ids = [...new Set(rows.filter((r) => r.mediaType === mediaType).map((r) => r.tmdbId))];
    if (!ids.length) continue;
    const found = await db
      .selectDistinct({ id: userTitles.tmdbId })
      .from(userTitles)
      .where(and(eq(userTitles.mediaType, mediaType), inArray(userTitles.tmdbId, ids), inArray(userTitles.status, [...WAITING_SHELVES])));
    for (const f of found) wanted.add(`${mediaType}|${f.id}`);
  }
  return rows.filter((r) => wanted.has(`${r.mediaType}|${r.tmdbId}`));
}

/** Insert new departures, refresh known ones (date, `last_seen_at`). `rows` must be unique per (title, service). */
export async function upsertDepartures(db: SyncDb, rows: DepartureRow[], now: Date): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    const values = sql.join(
      rows.slice(i, i + 200).map((r) => sql`(${r.mediaType}, ${r.tmdbId}, ${r.serviceKey}, ${r.optionType}, null::integer, ${REFERENCE_COUNTRY}, ${r.leavingOn}::date, ${r.expiresAt.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)`),
      sql`, `,
    );
    await db.execute(sql`
      insert into title_departures (media_type, tmdb_id, service_key, option_type, season, country, leaving_on, expires_at, first_seen_at, last_seen_at)
      values ${values}
      on conflict (media_type, tmdb_id, country, service_key, (coalesce(season, 0))) do update set
        option_type = excluded.option_type, leaving_on = excluded.leaving_on, expires_at = excluded.expires_at, last_seen_at = excluded.last_seen_at`);
  }
}

// ── the sweep ───────────────────────────────────────────────────────────────

type PageFetcher = (catalogs: string, opts: { showType: "movie" | "series"; from: number; to: number; cursor?: string | null }) => Promise<SaChangesPage>;

export interface SweepSummary {
  skipped?: string;
  calls: number;
  changes: number;
  kept: number;
  /** Every pass read far enough ahead (10 days). */
  complete: boolean;
  rateLimited: boolean;
  catalogs: string[];
}

export async function runDeparturesSweep(db: SyncDb, opts: { now?: Date; fetchPage?: PageFetcher; force?: boolean } = {}): Promise<SweepSummary> {
  const now = opts.now ?? new Date();
  const out: SweepSummary = { calls: 0, changes: 0, kept: 0, complete: false, rateLimited: false, catalogs: [] };
  const fetchPage = opts.fetchPage ?? (saConfigured() ? getExpiringChanges : null);
  if (!fetchPage) return { ...out, skipped: "STREAMING_AVAILABILITY_API_KEY not set" };

  const st = await readDeparturesState(db, now);
  if (!opts.force && st.lastAttempt && now.getTime() - new Date(st.lastAttempt).getTime() < CFG.everyDays * DAY - CFG.slackHours * HOUR) return { ...out, skipped: "not due" };

  // Pages we may read: this sweep's cap, what is left of the month's 80 calls, and what the API's own quota says is left.
  const quota = await getState<SaQuota>(db, "sa_quota");
  const quotaLeft = quota && new Date(quota.reset).getTime() > now.getTime() ? quota.granted - quota.used : Infinity;
  const cap = Math.min(CFG.maxPages, CFG.monthlyCalls - (st.calls ?? 0), quotaLeft);
  if (cap <= 0) return { ...out, skipped: "no calls left this month" };
  const catalogs = await sweepCatalogs(db);
  if (!catalogs.length) return { ...out, skipped: "nobody is waiting for a title on a service we can ask about" };
  out.catalogs = catalogs;

  // Paid before free, movies before series; every later pass keeps at least one page.
  const byGroup = (g: Group) => catalogs.filter((c) => c.endsWith(".free") === (g === "free")).join(",");
  const passes = (["paid", "free"] as const).flatMap((group) => (["movie", "series"] as const).map((showType) => ({ group, showType, catalogs: byGroup(group) }))).filter((p) => p.catalogs);

  const nowSec = Math.floor(now.getTime() / 1000);
  const from = nowSec + CFG.fromDays * 86_400;
  const to = nowSec + CFG.toDays * 86_400;
  const target = nowSec + COVER_DAYS * 86_400;
  const coverage: Record<string, Coverage> = { ...(st.passes ?? {}) };
  let left = cap;
  let allCovered = true;
  let ran = 0;
  const save = async () => {
    out.complete = allCovered && !out.rateLimited;
    await setState(db, DEPARTURES_STATE_KEY, { ...st, month: monthOf(now), calls: (st.calls ?? 0) + out.calls, lastAttempt: now.toISOString(), passes: coverage } satisfies DeparturesState);
    // The links step reads its quota from here: keep it current with our calls.
    if (saState.quota) await setState(db, "sa_quota", saState.quota);
  };
  try {
    for (let i = 0; i < passes.length && left > 0; i++, ran++) {
      const { group, showType, catalogs: param } = passes[i];
      const mediaType: MediaType = showType === "movie" ? "movie" : "tv";
      const passCap = Math.min(left, Math.max(1, left - (passes.length - i - 1)));
      let cursor: string | null = null;
      let readTo: number | null = null; // how far ahead this pass has read (unix seconds); null = no page yet
      let stopped = false;
      for (let pages = 0; pages < passCap && !stopped; pages++) {
        let page: SaChangesPage;
        try {
          page = await fetchPage(param, { showType, from, to, cursor });
        } catch (err) {
          if (err instanceof SaRateLimitError) {
            console.warn("[departures] 429 from Streaming Availability: stopping");
            out.rateLimited = true;
            stopped = true;
            left = 0;
          } else {
            console.error(`[departures] ${showType} ${group} page failed:`, err instanceof Error ? err.message : err);
            out.calls++;
            left--;
            stopped = true;
          }
          allCovered = false;
          break;
        }
        out.calls++;
        left--;
        out.changes += page.changes.length;
        const kept = await onShelves(db, toDepartures(page, now));
        if (kept.length) await upsertDepartures(db, kept, now);
        out.kept += kept.length;
        const last = page.changes.at(-1)?.timestamp;
        if (!page.hasMore || !page.nextCursor) {
          readTo = to + 1; // read to the end of the window
          break;
        }
        if (typeof last === "number") readTo = Math.max(readTo ?? 0, last);
        cursor = page.nextCursor;
        if (readTo !== null && readTo >= target) break; // far enough: a title leaving in 7 days has been seen
      }
      if (readTo !== null) coverage[passKey(mediaType, group)] = { at: now.toISOString(), to: new Date(readTo * 1000).toISOString() };
      if (readTo === null || readTo < target) allCovered = false;
    }
    if (ran < passes.length) allCovered = false; // out of pages (or a 429) before the last passes started
  } catch (err) {
    allCovered = false;
    await save();
    throw err;
  }
  await save();
  return out;
}

// ── the notifier ────────────────────────────────────────────────────────────

/**
 * Create the `departure_soon` notifications for departures 0 to 7 days away that the latest complete sweep still reported. Returns how many were created.
 * `now` only decides "today" (New York) and how old a sweep may be.
 */
export async function notifyDepartures(db: SyncDb, now = new Date()): Promise<number> {
  const st = await readDeparturesState(db, now);
  const trusted = (r: { mediaType: MediaType; serviceKey: string; expiresAt: Date; lastSeenAt: Date }) => {
    const group = groupOf(r.serviceKey);
    const cov = group ? st.passes?.[passKey(r.mediaType, group)] : undefined;
    return !!cov && now.getTime() - new Date(cov.at).getTime() <= MAX_STALE_DAYS * DAY && r.lastSeenAt >= new Date(cov.at) && r.expiresAt < new Date(cov.to);
  };
  if (!st.passes) return 0;
  const today = todayUS(now);
  const rows = await db
    .select({
      userId: userTitles.userId,
      mediaType: titleDepartures.mediaType,
      tmdbId: titleDepartures.tmdbId,
      serviceKey: titleDepartures.serviceKey,
      date: titleDepartures.leavingOn,
      expiresAt: titleDepartures.expiresAt,
      lastSeenAt: titleDepartures.lastSeenAt,
      mine: userSettings.services,
    })
    .from(userTitles)
    .innerJoin(titleDepartures, and(eq(titleDepartures.mediaType, userTitles.mediaType), eq(titleDepartures.tmdbId, userTitles.tmdbId)))
    .leftJoin(userSettings, eq(userSettings.userId, userTitles.userId))
    .where(
      and(
        inArray(userTitles.status, [...WAITING_SHELVES]),
        isNull(titleDepartures.season), // v1: whole titles only
        // Only people in the country the title leaves (the sweep covers the reference country only, so others get none yet).
        sql`${titleDepartures.country} = coalesce(${userSettings.country}, ${DEFAULT_COUNTRY})`,
        gte(titleDepartures.leavingOn, today),
        lte(titleDepartures.leavingOn, addDays(today, CFG.noticeDays)),
      ),
    );
  // Fresh rows only; saved services only (no saved services means all of them).
  const mine = rows.filter((r) => trusted(r) && (!r.mine?.length || r.mine.includes(r.serviceKey)));
  const wanted = await enabledRows(db, mine, "departure_soon");
  let created = 0;
  for (let i = 0; i < wanted.length; i += 500) {
    const made = await db
      .insert(notifications)
      .values(
        wanted.slice(i, i + 500).map((r) => ({
          userId: r.userId,
          type: "departure_soon" as const,
          mediaType: r.mediaType,
          tmdbId: r.tmdbId,
          dedupeKey: `${r.serviceKey}-${r.date}`,
          payload: { service: r.serviceKey, date: r.date } satisfies DeparturePayload,
          createdAt: now,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    created += made.length;
  }
  return created;
}

// ── the step ────────────────────────────────────────────────────────────────

export interface DeparturesSummary {
  sweep: SweepSummary | null;
  notified: number;
}

/** Sweep (when due and affordable), then notify. A failure in one never stops the other, and neither breaks the sync. */
export async function runDeparturesSync(db: SyncDb, opts: { now?: Date; fetchPage?: PageFetcher; force?: boolean } = {}): Promise<DeparturesSummary> {
  const s: DeparturesSummary = { sweep: null, notified: 0 };
  try {
    s.sweep = await runDeparturesSweep(db, opts);
  } catch (err) {
    console.error("[departures] sweep failed:", err instanceof Error ? err.message : err);
  }
  try {
    s.notified = await notifyDepartures(db, opts.now);
  } catch (err) {
    console.error("[departures] notify failed:", err instanceof Error ? err.message : err);
  }
  console.log(`[departures] ${JSON.stringify(s)}`);
  return s;
}
