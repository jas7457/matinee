"use server";

import { and, eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { ZodError } from "zod";
import { db } from "@/db";
import { shows, titleNotify } from "@/db/schema";
import { setNotificationPref, setTitleNotifyMode } from "@/lib/notification-prefs";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { getShowProgress, markEpisode, markSeason, rateSeason, TITLE_NOTIFY_MAX, TvError, type MarkResult, type ShowProgress } from "@/lib/tv-watch";
import { clearShowProgress, getSeasonUI } from "@/lib/tv-ui-queries";
import type { EpisodeUI } from "@/lib/tv-ui";
import { clearShowProgressInput, loadSeasonInput, markEpisodeInput, markSeasonInput, rateSeasonInput, setNotificationPrefInput, setTitleNotifyInput } from "@/lib/tv-validation";
import { ensureShowBudgeted } from "@/sync/tv-ondemand";
import type { SyncDb } from "@/sync/run";

/**
 * TV tracking server actions (episode / season check-offs, season ratings, notification settings). Like the others: Next's origin check on POSTs,
 * the acting user ALWAYS comes from the session (never from the input; a smuggled `userId` is dropped by zod), every input is validated
 * (src/lib/tv-validation.ts), every call is rate limited per user (`tv`, 120/min) and they return a result object instead of throwing.
 */
export type TvResult<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; signedIn: boolean; error: string };

async function run<T>(fn: (u: SessionUser) => Promise<T>): Promise<TvResult<T>> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in to do that." };
  try {
    await checkRate(db, u.id, "tv");
    return { ok: true, ...(await fn(u)) };
  } catch (e) {
    if (e instanceof RateLimitError || e instanceof TvError) return { ok: false, signedIn: true, error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, error: e.issues[0]?.message ?? "That doesn’t look right." };
    console.error("tv action failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}

/** The show must exist in our `shows` table (fetched from TMDB within the on-demand budget when it is new to us). */
async function requireShow(showId: number) {
  const r = await ensureShowBudgeted(db as unknown as SyncDb, showId);
  if (r === "missing") throw new TvError("We couldn’t find that show.");
  if (r === "budget") throw new TvError("We can’t add new shows right now. Please try again later.");
}

type Marked = MarkResult & { progress: ShowProgress };

/** { showId, season, episode, watched, includeEarlier? } → { changed, shelf, shelfChanged, progress }. Aired episodes only; `includeEarlier` marks every earlier aired episode too. */
export async function markEpisodeAction(input: unknown): Promise<TvResult<Marked>> {
  return run(async (u) => {
    const i = markEpisodeInput.parse(input ?? {});
    await requireShow(i.showId);
    const r = await markEpisode(db, u.id, i);
    return { ...r, progress: await getShowProgress(db, u.id, i.showId) };
  });
}

/** { showId, season, watched } → same shape. Marking = every aired episode of the season; unmarking clears the season. */
export async function markSeasonAction(input: unknown): Promise<TvResult<Marked>> {
  return run(async (u) => {
    const i = markSeasonInput.parse(input ?? {});
    await requireShow(i.showId);
    const r = await markSeason(db, u.id, i);
    return { ...r, progress: await getShowProgress(db, u.id, i.showId) };
  });
}

/** { showId, season, rating: 1..20 | null } → { rating }. */
export async function rateSeasonAction(input: unknown): Promise<TvResult<{ rating: number | null }>> {
  return run(async (u) => {
    const i = rateSeasonInput.parse(input ?? {});
    await requireShow(i.showId);
    return rateSeason(db, u.id, i);
  });
}

/** { mediaType: "tv", tmdbId, mode: "all" | "seasons" | "off" | null (back to the shelf's default) } */
export async function setTitleNotifyAction(input: unknown): Promise<TvResult<{ mode: "all" | "seasons" | "off" | null }>> {
  return run(async (u) => {
    const i = setTitleNotifyInput.parse(input ?? {});
    const [known] = await db.select({ id: shows.tmdbId }).from(shows).where(eq(shows.tmdbId, i.tmdbId));
    if (!known) throw new TvError("We couldn’t find that show.");
    if (i.mode !== null) {
      const [mine] = await db.select({ n: sql<number>`count(*)::int` }).from(titleNotify).where(eq(titleNotify.userId, u.id));
      const [has] = await db.select({ id: titleNotify.tmdbId }).from(titleNotify).where(and(eq(titleNotify.userId, u.id), eq(titleNotify.mediaType, "tv"), eq(titleNotify.tmdbId, i.tmdbId)));
      if (!has && (mine?.n ?? 0) >= TITLE_NOTIFY_MAX) throw new TvError("That’s too many notification overrides.");
    }
    await setTitleNotifyMode(db, u.id, i.tmdbId, i.mode);
    return { mode: i.mode };
  });
}

/** { type, enabled } for any notification type in the settings (TV, movies, friends and lists). */
export async function setNotificationPrefAction(input: unknown): Promise<TvResult<{ type: string; enabled: boolean }>> {
  return run(async (u) => {
    const i = setNotificationPrefInput.parse(input ?? {});
    await setNotificationPref(db, u.id, i.type as Parameters<typeof setNotificationPref>[2], i.enabled);
    return { type: i.type, enabled: i.enabled };
  });
}

/** "Also clear your episode progress?" (removing a show from the shelves): { showId } → { watches, ratings } deleted. Only the session user's own rows. */
export async function clearShowProgressAction(input: unknown): Promise<TvResult<{ watches: number; ratings: number }>> {
  return run(async (u) => clearShowProgress(db, u.id, clearShowProgressInput.parse(input ?? {})));
}

/** Season reads of the show page: at most this many per minute per IP (per server instance; a best-effort brake, the reads are cheap and cached rows). */
const seasonReads = createLimiter(120, 60_000);

/**
 * { showId, season } → the season's episodes (from the cache the show page fills; never calls TMDB). Public: a signed-out visitor reads the
 * same list with nothing watched; a signed-in user also gets their check-offs (the user always comes from the session).
 */
export async function loadSeasonAction(input: unknown): Promise<{ ok: true; episodes: EpisodeUI[] } | { ok: false; error: string }> {
  try {
    const i = loadSeasonInput.parse(input ?? {});
    if (!seasonReads.hit(clientIp(await headers()))) return { ok: false, error: "Too many requests. Please wait a bit and try again." };
    const u = await getSessionUser();
    return { ok: true, episodes: await getSeasonUI(db, u?.id ?? null, i.showId, i.season) };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: "That doesn’t look right." };
    console.error("loadSeasonAction failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "Couldn’t load the episodes. Please try again." };
  }
}
