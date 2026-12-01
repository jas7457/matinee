/**
 * TV tracking sync step (`runTvTrackingSync`, run after the TV catalog sync in `pnpm sync:tv`, resumable and time-boxed):
 *
 *  1. refreshWatchlistShows: Want-to-watch shows that aren't available yet are re-fetched (`syncShow`) about once a day, so "arrives on your services" notices it.
 *  2. refreshTrackedSeasons: seasons + episodes of every tracked show (a TV shelf row, an episode watch, a season rating) are filled or refreshed
 *     (tv-seasons.ts: airing seasons daily, others weekly). Most overdue first; the state is in the rows' timestamps, so a cut-off run just continues next time.
 *  3. notifyTv: the alerts, one per user and release day. Types (the global toggle AND the show's mode / the shelf's default decide who gets what, tv-tracking.ts):
 *       tv_new_episodes      a drop (episodes of a season sharing an air date) from today back `DROP_LOOKBACK_DAYS`, key "S2-2025-09-03"
 *       tv_season_premiere   the drop that opens a season, for users who don't get drops (Watched, "seasons" mode), key "S2"
 *       tv_season_announced  a season whose date we first saw AFTER the show's first store (never the baseline) and after the user added the show, still ahead, key "S3"
 *       tv_on_your_services  a Want-to-watch show that wasn't available when saved and now is on one of the user's saved services (flatrate / free / ads), key "services"
 *     Nothing is sent for what happened before the user added the show, for drops they already watched, or for a Stopped show (unless they chose a mode).
 *     Reruns are safe: `notifications_unique_keyed` (user, type, show, dedupe_key).
 *  4. autoCompleteShows: a show on Watching that has ended and is fully watched moves to Watched.
 */
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { notifications, providers, services, showAvailability, showEpisodes, shows, showSeasons, titleCountry, titleNotify, userEpisodeWatches, userSettings, userTitles, type TvDropPayload, type TvSeasonPayload, type TvServicesPayload } from "../db/schema";
import { DEFAULT_COUNTRY, type CountryCode } from "../lib/countries";
import { addDays, todayUS, usDay } from "../lib/format";
import { disabledTypes, titleModes } from "../lib/notification-prefs";
import { computeProgress, dropKey, epKey, isEndedStatus, seasonKey, shouldAutoComplete, showDrops, wantsTvNotification, type TvNotifyType } from "../lib/tv-tracking";
import type * as tmdb from "../lib/tmdb";
import type { SyncDb } from "./run";
import { readyCountries } from "./watchlist";
import { pruneSeasonCache, planRefresh, refreshShowSeasons, trackedShowIds } from "./tv-seasons";

/** A missed daily run still announces a release day for this many days (never before the user added the show). */
export const DROP_LOOKBACK_DAYS = 3;
export const WATCHLIST_SHOW_RECHECK_MS = 20 * 3_600_000;
const CONCURRENCY = 4;

type Fetch = typeof tmdb.getTvSeasons;

/* ───────────────────────── 1. watchlist shows ───────────────────────── */

/** Want-to-watch shows (that someone still waits for) not available as of our last look and due for a re-check. */
export async function dueWatchlistShows(db: SyncDb, now = new Date(), limit = 300): Promise<number[]> {
  const rows = await db
    .selectDistinct({ id: userTitles.tmdbId, checked: shows.detailsFetchedAt })
    .from(userTitles)
    .leftJoin(shows, eq(shows.tmdbId, userTitles.tmdbId))
    .leftJoin(userSettings, eq(userSettings.userId, userTitles.userId))
    // Available as of our last look in the person's own country (a show only Canada has is never "available" in the US columns).
    .leftJoin(titleCountry, and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, userTitles.tmdbId), sql`${titleCountry.country} = coalesce(${userSettings.country}, ${DEFAULT_COUNTRY})`))
    .where(
      and(
        eq(userTitles.mediaType, "tv"),
        eq(userTitles.status, "want_to_watch"),
        eq(userTitles.availableAtAdd, false),
        isNull(userTitles.notifiedAt),
        or(isNull(shows.tmdbId), sql`coalesce(${titleCountry.isAvailable}, false) = false`),
        or(isNull(shows.detailsFetchedAt), lt(shows.detailsFetchedAt, new Date(now.getTime() - WATCHLIST_SHOW_RECHECK_MS))),
      ),
    )
    .orderBy(sql`${shows.detailsFetchedAt} asc nulls first`, userTitles.tmdbId)
    .limit(limit);
  return rows.map((r) => r.id);
}

export async function refreshWatchlistShows(db: SyncDb, sync: (db: SyncDb, id: number) => Promise<void>, deadline: number, now = new Date()): Promise<{ checked: number; failed: number }> {
  const ids = await dueWatchlistShows(db, now);
  let checked = 0;
  let failed = 0;
  for (let i = 0; i < ids.length && Date.now() < deadline; i += CONCURRENCY) {
    const chunk = ids.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(chunk.map((id) => sync(db, id)));
    results.forEach((r, j) => {
      if (r.status === "fulfilled") checked++;
      else {
        failed++;
        console.error(`watchlist show check failed for ${chunk[j]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
  }
  return { checked, failed };
}

/* ───────────────────────── 2. seasons of tracked shows ───────────────────────── */

/** Tracked shows whose seasons are missing or due, most overdue first. */
export async function dueSeasonShows(db: SyncDb, now = new Date()): Promise<number[]> {
  const tracked = await trackedShowIds(db);
  if (!tracked.length) return [];
  const today = todayUS(now);
  const known = await db.select({ id: shows.tmdbId, status: shows.status }).from(shows).where(inArray(shows.tmdbId, tracked));
  const seasons = await db.select().from(showSeasons).where(inArray(showSeasons.showId, known.map((k) => k.id)));
  const last = await db
    .select({ showId: showEpisodes.showId, season: showEpisodes.seasonNumber, last: sql<string | null>`max(${showEpisodes.airDate})::text` })
    .from(showEpisodes)
    .where(inArray(showEpisodes.showId, known.map((k) => k.id)))
    .groupBy(showEpisodes.showId, showEpisodes.seasonNumber);
  const seasonsBy = Map.groupBy(seasons, (s) => s.showId);
  const lastBy = new Map<number, Map<number, string | null>>();
  for (const l of last) (lastBy.get(l.showId) ?? lastBy.set(l.showId, new Map()).get(l.showId)!).set(l.season, l.last);
  const due: { id: number; at: number }[] = [];
  for (const k of known) {
    const rows = seasonsBy.get(k.id) ?? [];
    const plan = planRefresh({ status: k.status, seasons: rows, last: lastBy.get(k.id) ?? new Map(), today, now });
    if (plan.listDue || plan.dueSeasons.length) due.push({ id: k.id, at: rows.length ? Math.min(...rows.map((r) => r.checkedAt.getTime())) : 0 });
  }
  return due.sort((a, b) => a.at - b.at).map((d) => d.id);
}

export async function refreshTrackedSeasons(db: SyncDb, deadline: number, opts: { now?: Date; fetch?: Fetch } = {}): Promise<{ refreshed: number; failed: number; remaining: number }> {
  const ids = await dueSeasonShows(db, opts.now);
  let refreshed = 0;
  let failed = 0;
  let i = 0;
  for (; i < ids.length && Date.now() < deadline; i += CONCURRENCY) {
    const chunk = ids.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(chunk.map((id) => refreshShowSeasons(db, id, { now: opts.now, fetch: opts.fetch })));
    results.forEach((r, j) => {
      if (r.status === "fulfilled") refreshed++;
      else {
        failed++;
        console.error(`seasons failed for ${chunk[j]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    });
  }
  return { refreshed, failed, remaining: Math.max(0, ids.length - i) };
}

/* ───────────────────────── 3. notifications ───────────────────────── */

type Recipient = { userId: string; showId: number; shelf: string | null; addedAt: Date };
type NewNotification = typeof notifications.$inferInsert;

async function insertAll(db: SyncDb, rows: NewNotification[]): Promise<number> {
  let created = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const r = await db.insert(notifications).values(rows.slice(i, i + 500)).onConflictDoNothing().returning({ id: notifications.id });
    created += r.length;
  }
  return created;
}

/**
 * Everyone with a TV shelf row for a show we have, **plus people with no shelf row who chose "Every release" or "New seasons only" for it**
 * (the bell works without a shelf: `shelf` is null, the mode decides, and "since when" is the day they chose it), plus what decides who wants what.
 */
async function loadRecipients(db: SyncDb) {
  const shelved: Recipient[] = await db
    .select({ userId: userTitles.userId, showId: userTitles.tmdbId, shelf: userTitles.status, addedAt: userTitles.addedAt })
    .from(userTitles)
    .innerJoin(shows, eq(shows.tmdbId, userTitles.tmdbId))
    .where(eq(userTitles.mediaType, "tv"));
  const shelfless: Recipient[] = await db
    .select({ userId: titleNotify.userId, showId: titleNotify.tmdbId, shelf: sql<string | null>`null`, addedAt: titleNotify.updatedAt })
    .from(titleNotify)
    .innerJoin(shows, eq(shows.tmdbId, titleNotify.tmdbId))
    .where(
      and(
        eq(titleNotify.mediaType, "tv"),
        inArray(titleNotify.mode, ["all", "seasons"]),
        sql`not exists (select 1 from user_titles t where t.user_id = ${titleNotify.userId} and t.media_type = 'tv' and t.tmdb_id = ${titleNotify.tmdbId})`,
      ),
    );
  const recipients = [...shelved, ...shelfless];
  const userIds = recipients.map((r) => r.userId);
  const [off, modes] = await Promise.all([disabledTypes(db, userIds, ["tv_new_episodes", "tv_season_announced", "tv_season_premiere", "tv_on_your_services"]), titleModes(db, userIds, recipients.map((r) => r.showId))]);
  const wants = (r: Recipient, type: TvNotifyType) => wantsTvNotification({ type, shelf: r.shelf, mode: modes.get(`${r.userId}|${r.showId}`), globalEnabled: !off.get(r.userId)?.has(type) });
  return { recipients, wants };
}

/** "tv_season_announced": a season whose premiere date we first learned after the show's first store (and after the user added the show), still ahead. */
export async function notifySeasonsAnnounced(db: SyncDb, now = new Date()): Promise<number> {
  const today = todayUS(now);
  const { recipients, wants } = await loadRecipients(db);
  if (!recipients.length) return 0;
  const seasons = await db
    .select()
    .from(showSeasons)
    .where(and(inArray(showSeasons.showId, [...new Set(recipients.map((r) => r.showId))]), eq(showSeasons.baseline, false), sql`${showSeasons.seasonNumber} > 0`, sql`${showSeasons.datedSeenAt} is not null`, sql`${showSeasons.airDate} > ${today}`));
  const seasonsBy = Map.groupBy(seasons, (s) => s.showId);
  const rows: NewNotification[] = [];
  for (const r of recipients) {
    if (!wants(r, "tv_season_announced")) continue;
    for (const s of seasonsBy.get(r.showId) ?? []) {
      if (s.datedSeenAt! < r.addedAt) continue; // announced before they started following the show
      const payload: TvSeasonPayload = { season: s.seasonNumber, date: s.airDate!, episodes: s.episodeCount && s.episodeCount > 0 ? s.episodeCount : null };
      rows.push({ userId: r.userId, type: "tv_season_announced", mediaType: "tv", tmdbId: r.showId, dedupeKey: seasonKey(s.seasonNumber), payload, createdAt: now });
    }
  }
  return insertAll(db, rows);
}

/** "tv_new_episodes" / "tv_season_premiere": release days from `today - DROP_LOOKBACK_DAYS` to today. */
export async function notifyDrops(db: SyncDb, now = new Date()): Promise<number> {
  const today = todayUS(now);
  const from = addDays(today, -DROP_LOOKBACK_DAYS);
  const { recipients, wants } = await loadRecipients(db);
  if (!recipients.length) return 0;
  const showIds = [...new Set(recipients.map((r) => r.showId))];
  const E = showEpisodes;
  // Whole seasons that have an episode in the window (drops are labelled against the full season).
  const eps = await db
    .select()
    .from(E)
    .where(and(inArray(E.showId, showIds), sql`${E.seasonNumber} > 0`, sql`exists (select 1 from show_episodes x where x.show_id = ${E.showId} and x.season_number = ${E.seasonNumber} and x.air_date >= ${from} and x.air_date <= ${today})`));
  if (!eps.length) return 0;
  const counts = await db.select({ showId: showSeasons.showId, n: showSeasons.seasonNumber, count: showSeasons.episodeCount }).from(showSeasons).where(inArray(showSeasons.showId, [...new Set(eps.map((e) => e.showId))]));
  const watchRows = await db
    .select({ userId: userEpisodeWatches.userId, showId: userEpisodeWatches.showId, s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber })
    .from(userEpisodeWatches)
    .where(and(inArray(userEpisodeWatches.showId, [...new Set(eps.map((e) => e.showId))]), inArray(userEpisodeWatches.userId, [...new Set(recipients.map((r) => r.userId))])));
  const watched = new Set(watchRows.map((w) => `${w.userId}|${w.showId}|${epKey(w.s, w.e)}`));
  const epsBy = Map.groupBy(eps, (e) => e.showId);
  const dropsBy = new Map(
    [...epsBy].map(([showId, list]) => [
      showId,
      showDrops(list.map((e) => ({ season: e.seasonNumber, episode: e.episodeNumber, airDate: e.airDate })), Object.fromEntries(counts.filter((c) => c.showId === showId).map((c) => [c.n, c.count]))).filter((d) => d.date >= from && d.date <= today),
    ]),
  );
  const rows: NewNotification[] = [];
  for (const r of recipients) {
    const addedDay = usDay(r.addedAt);
    for (const d of dropsBy.get(r.showId) ?? []) {
      if (d.date < addedDay) continue; // aired before they added the show
      if (d.episodes.every((e) => watched.has(`${r.userId}|${r.showId}|${epKey(d.season, e)}`))) continue;
      const payload: TvDropPayload = { season: d.season, kind: d.kind, first: d.first, last: d.last, count: d.count, total: d.total, part: d.part, parts: d.parts, date: d.date };
      // One alert per release day: users who get drops get the drop (a premiere is a drop too); the others get just the premiere.
      if (wants(r, "tv_new_episodes")) rows.push({ userId: r.userId, type: "tv_new_episodes", mediaType: "tv", tmdbId: r.showId, dedupeKey: dropKey(d), payload, createdAt: now });
      else if (d.premiere && wants(r, "tv_season_premiere")) rows.push({ userId: r.userId, type: "tv_season_premiere", mediaType: "tv", tmdbId: r.showId, dedupeKey: seasonKey(d.season), payload, createdAt: now });
    }
  }
  return insertAll(db, rows);
}

/** "tv_on_your_services": Want-to-watch shows that weren't available when saved and now are on one of the user's saved services. */
export async function notifyOnYourServices(db: SyncDb, now = new Date()): Promise<number> {
  // Available in the person's own country, once that country's first collection is done.
  const ready = await readyCountries(db);
  const country = sql<string>`coalesce(${userSettings.country}, ${DEFAULT_COUNTRY})`;
  const waiting = await db
    .select({ userId: userTitles.userId, showId: userTitles.tmdbId, mine: userSettings.services, country })
    .from(userTitles)
    .innerJoin(shows, eq(shows.tmdbId, userTitles.tmdbId))
    .innerJoin(userSettings, eq(userSettings.userId, userTitles.userId))
    .innerJoin(titleCountry, and(eq(titleCountry.mediaType, "tv"), eq(titleCountry.tmdbId, userTitles.tmdbId), sql`${titleCountry.country} = ${country}`))
    .where(and(eq(userTitles.mediaType, "tv"), eq(userTitles.status, "want_to_watch"), eq(userTitles.availableAtAdd, false), isNull(userTitles.notifiedAt), eq(titleCountry.isAvailable, true)));
  const eligible = waiting.filter((w) => w.mine && w.mine.length && ready.has(w.country as CountryCode));
  if (!eligible.length) return 0;
  const showIds = [...new Set(eligible.map((w) => w.showId))];
  const offers = await db
    .select({ showId: showAvailability.showId, country: showAvailability.country, key: providers.serviceKey, name: services.name, order: services.sortOrder })
    .from(showAvailability)
    .innerJoin(providers, eq(providers.id, showAvailability.providerId))
    .innerJoin(services, eq(services.key, providers.serviceKey))
    .where(and(inArray(showAvailability.showId, showIds), inArray(showAvailability.country, [...new Set(eligible.map((w) => w.country))]), inArray(showAvailability.type, ["flatrate", "free", "ads"])));
  const offersBy = Map.groupBy(offers, (o) => `${o.showId}|${o.country}`);
  const userIds = eligible.map((w) => w.userId);
  const [off, modes] = await Promise.all([disabledTypes(db, userIds, ["tv_on_your_services"]), titleModes(db, userIds, showIds)]);
  const rows: NewNotification[] = [];
  const consume: { userId: string; showId: number }[] = [];
  for (const w of eligible) {
    const names = [...new Map((offersBy.get(`${w.showId}|${w.country}`) ?? []).filter((o) => w.mine!.includes(o.key!)).sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000)).map((o) => [o.key, o.name])).values()];
    if (!names.length) continue; // not on one of their services (yet)
    consume.push({ userId: w.userId, showId: w.showId });
    if (!wantsTvNotification({ type: "tv_on_your_services", shelf: "want_to_watch", mode: modes.get(`${w.userId}|${w.showId}`), globalEnabled: !off.get(w.userId)?.has("tv_on_your_services") })) continue;
    const payload: TvServicesPayload = { services: names.slice(0, 6) };
    rows.push({ userId: w.userId, type: "tv_on_your_services", mediaType: "tv", tmdbId: w.showId, dedupeKey: "services", payload, createdAt: now });
  }
  const created = await insertAll(db, rows);
  for (const c of consume) {
    await db.update(userTitles).set({ notifiedAt: now }).where(and(eq(userTitles.userId, c.userId), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, c.showId), eq(userTitles.status, "want_to_watch"), isNull(userTitles.notifiedAt)));
  }
  return created;
}

/* ───────────────────────── 4. status follows progress ───────────────────────── */

/** Shows on Watching that have ended and are fully watched (by someone who watched episodes) move to Watched. Returns how many moved. */
export async function autoCompleteShows(db: SyncDb, now = new Date()): Promise<number> {
  const today = todayUS(now);
  const mine = await db
    .select({ userId: userTitles.userId, showId: userTitles.tmdbId, status: shows.status })
    .from(userTitles)
    .innerJoin(shows, eq(shows.tmdbId, userTitles.tmdbId))
    .where(and(eq(userTitles.mediaType, "tv"), eq(userTitles.status, "watching"), sql`${shows.status} in ('Ended', 'Canceled')`, sql`exists (select 1 from user_episode_watches w where w.user_id = ${userTitles.userId} and w.show_id = ${userTitles.tmdbId})`));
  if (!mine.length) return 0;
  const showIds = [...new Set(mine.map((m) => m.showId))];
  const eps = Map.groupBy(await db.select().from(showEpisodes).where(and(inArray(showEpisodes.showId, showIds), sql`${showEpisodes.seasonNumber} > 0`)), (e) => e.showId);
  const watches = Map.groupBy(
    await db.select({ userId: userEpisodeWatches.userId, showId: userEpisodeWatches.showId, s: userEpisodeWatches.seasonNumber, e: userEpisodeWatches.episodeNumber }).from(userEpisodeWatches).where(inArray(userEpisodeWatches.showId, showIds)),
    (w) => `${w.userId}|${w.showId}`,
  );
  let moved = 0;
  for (const m of mine) {
    const list = eps.get(m.showId);
    if (!list || !isEndedStatus(m.status)) continue;
    const w = watches.get(`${m.userId}|${m.showId}`) ?? [];
    const progress = computeProgress(list.map((e) => ({ season: e.seasonNumber, episode: e.episodeNumber, airDate: e.airDate })), new Set(w.map((x) => epKey(x.s, x.e))), today);
    if (!shouldAutoComplete({ current: "watching", started: progress.started, ended: true, progress })) continue;
    const r = await db
      .update(userTitles)
      .set({ status: "watched", statusChangedAt: now, watchedAt: now, updatedAt: now })
      .where(and(eq(userTitles.userId, m.userId), eq(userTitles.mediaType, "tv"), eq(userTitles.tmdbId, m.showId), eq(userTitles.status, "watching")))
      .returning({ id: userTitles.tmdbId });
    moved += r.length;
  }
  return moved;
}

/* ───────────────────────── the step ───────────────────────── */

export interface TvTrackingSummary {
  watchlistChecked: number;
  seasonsRefreshed: number;
  seasonsFailed: number;
  seasonsRemaining: number;
  pruned: number;
  announced: number;
  drops: number;
  onServices: number;
  completed: number;
}

/**
 * Everything above, in order. `syncShow` is injected (tv.ts's) so this file doesn't depend on the catalog sync at load time. A failure in
 * one part never stops the others. Safe to run any number of times a day.
 */
export async function runTvTrackingSync(db: SyncDb, opts: { deadline: number; now?: Date; syncShow: (db: SyncDb, id: number) => Promise<void>; fetch?: Fetch }): Promise<TvTrackingSummary> {
  const now = opts.now ?? new Date();
  const s: TvTrackingSummary = { watchlistChecked: 0, seasonsRefreshed: 0, seasonsFailed: 0, seasonsRemaining: 0, pruned: 0, announced: 0, drops: 0, onServices: 0, completed: 0 };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      console.error(`tv tracking: ${name} failed:`, err instanceof Error ? err.message : err);
    }
  };
  await step("watchlist shows", async () => void (s.watchlistChecked = (await refreshWatchlistShows(db, opts.syncShow, opts.deadline, now)).checked));
  await step("seasons", async () => {
    const r = await refreshTrackedSeasons(db, opts.deadline, { now, fetch: opts.fetch });
    s.seasonsRefreshed = r.refreshed;
    s.seasonsFailed = r.failed;
    s.seasonsRemaining = r.remaining;
  });
  await step("prune", async () => void (s.pruned = await pruneSeasonCache(db, now)));
  await step("season announcements", async () => void (s.announced = await notifySeasonsAnnounced(db, now)));
  await step("drops", async () => void (s.drops = await notifyDrops(db, now)));
  await step("on your services", async () => void (s.onServices = await notifyOnYourServices(db, now)));
  await step("auto-complete", async () => void (s.completed = await autoCompleteShows(db, now)));
  return s;
}
