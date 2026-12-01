"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { ZodError } from "zod";
import { db } from "@/db";
import { user } from "@/db/schema";
import { getAuth } from "@/lib/auth";
import { markAllRead } from "@/lib/notifications";
import { checkHandle, saveDefaultPrefs, saveSettings as saveSettingsToDb, saveWelcome, type HandleCheck, type SaveSettingsResult } from "@/lib/profile";
import { checkRate, RateLimitError, WRITE_LIMITS } from "@/lib/rate-limit";
import { type Prefs } from "@/lib/prefs";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { retractAfter, tellFriendsAfter } from "@/lib/review-after";
import { clearNotInterested, setNotInterested, undoNotInterested, type MarkResult } from "@/lib/not-interested";
import { removeTitle, restoreTitle, setRating, setReview, setStatus, type RestoreResult } from "@/lib/titles";
import { signRemovedTitle, verifyRemovedTitle } from "@/lib/title-undo";
import { syncMovie, type SyncDb } from "@/sync/run";
import { syncShow } from "@/sync/tv";

/**
 * Server actions are POSTs with Next's built-in origin check (CSRF), and the user is ALWAYS taken from the session cookie on
 * the server: no action accepts a user id from the client. Every write is rate limited per user, validated with zod
 * (src/lib/validation.ts, inside src/lib/titles.ts / profile.ts) and returns a result object instead of throwing.
 */
export type ActionResult = { ok: true } | { ok: false; signedIn: boolean; error: string };

/** A title we've never seen gets its row first (movie: `syncMovie`, TV show: `syncShow`). */
const fetchMovie = (id: number, mediaType: "movie" | "tv" = "movie") => (mediaType === "tv" ? syncShow(db as unknown as SyncDb, id) : syncMovie(db as unknown as SyncDb, id));

async function run(bucket: keyof typeof WRITE_LIMITS, fn: (u: SessionUser) => Promise<void>): Promise<ActionResult> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in to do that." };
  try {
    await checkRate(db, u.id, bucket);
    await fn(u);
    return { ok: true };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, signedIn: true, error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, error: e.issues[0]?.message ?? "That doesn't look right." };
    console.error("action failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}

/* ───────── shelves, ratings, reviews ───────── */

/** Put a title on a shelf: { tmdbId, status, mediaType? } (mediaType "movie" unless "tv"). */
export async function setTitleStatus(input: unknown): Promise<ActionResult> {
  return run("write", (u) => setStatus(db, u.id, input, fetchMovie));
}

/**
 * Take a title off every shelf (its rating and review go too): { tmdbId, mediaType?, onlyIfBare? }. Answers `lost` (the rating / review that went with it) and an `undo` token (signed, see `title-undo.ts`) that
 * `restoreTitleAction` turns back into the exact row; absent when there was nothing to remove (or no secret is configured: the client then falls back to the shelf).
 * `onlyIfBare` (the one-tap toggle): a title with a rating or review is NOT removed; the answer is `{ ok: false, code: "has_extras", extras }` and the client asks first.
 * A removed shared review is taken back out of friends' bells (after the response).
 */
export type RemoveActionResult = ActionResult | (Extract<ActionResult, { ok: true }> & { undo?: string; lost?: ("rating" | "review")[] }) | (Extract<ActionResult, { ok: false }> & { code: "has_extras"; extras: { rating: number | null; review: boolean } });
export async function removeTitleAction(input: unknown): Promise<RemoveActionResult> {
  let undo: string | undefined;
  let extras: { rating: number | null; review: boolean } | undefined;
  let retract: { authorId: string; kind: "movie" | "tv"; tmdbId: number } | undefined;
  const lost: ("rating" | "review")[] = [];
  const r = await run("write", async (u) => {
    const res = await removeTitle(db, u.id, input);
    extras = res.hasExtras;
    const gone = res.gone;
    const secret = process.env.BETTER_AUTH_SECRET;
    if (gone && secret) undo = signRemovedTitle(secret, u.id, gone);
    // What went with the shelf row (the browser may not know the review: cards don't load it), so the Undo toast can say so.
    if (gone?.rating !== null && gone?.rating !== undefined) lost.push("rating");
    if (gone?.review) lost.push("review");
    // A shared review leaves friends' bells with the row (Undo doesn't tell them again).
    if (gone?.review && gone.reviewVisibility !== "private") retract = { authorId: u.id, kind: gone.mediaType, tmdbId: gone.tmdbId };
  });
  if (!r.ok) return r;
  // Only once the removal succeeded.
  if (retract) await retractAfter(db, retract.authorId, { kind: retract.kind, tmdbId: retract.tmdbId });
  if (extras) return { ok: false, signedIn: true, error: "This also deletes your rating and review.", code: "has_extras", extras };
  return { ...r, ...(undo ? { undo } : {}), ...(lost.length ? { lost } : {}) };
}

/**
 * The "Removed from … · Undo" toast's Undo: { undo } = the token `removeTitleAction` answered. Puts the row back exactly, also when the title was put back
 * meanwhile (see `restoreTitle`: nothing newer is overwritten); answers how it went (`outcome`, `shelf`, `gained`) so the toast can say "Already back on …".
 * An expired / invalid token is a plain refusal. Session user only, same write bucket.
 */
export async function restoreTitleAction(input: unknown): Promise<ActionResult | (Extract<ActionResult, { ok: true }> & RestoreResult)> {
  let result: RestoreResult | undefined;
  let expired = false;
  const r = await run("write", async (u) => {
    const secret = process.env.BETTER_AUTH_SECRET;
    const row = secret && input && typeof input === "object" ? verifyRemovedTitle(secret, u.id, (input as { undo?: unknown }).undo) : null;
    if (!row) {
      expired = true;
      return;
    }
    result = await restoreTitle(db, u.id, row);
  });
  if (!r.ok) return r;
  if (expired || !result) return { ok: false, signedIn: true, error: "That undo has expired." };
  return { ...r, ...result };
}

/** { tmdbId, rating } with rating in quarter stars 1..20, or null to clear. */
export async function rateTitle(input: unknown): Promise<ActionResult> {
  return run("write", (u) => setRating(db, u.id, input, fetchMovie));
}

/** { tmdbId, text, visibility }: empty text deletes the review. */
export async function reviewTitle(input: unknown): Promise<ActionResult> {
  return run("review", (u) => setReview(db, u.id, input, fetchMovie, new Date(), tellFriendsAfter(db, u.id)));
}

/* ───────── not interested ───────── */

/**
 * "Not interested": { tmdbId, mediaType }. Keeps the title out of discovery; a title on Want to watch leaves that shelf (`removedFromWant`, so
 * the client can put it back on Undo). Rate-limited like the other title actions.
 */
export async function markNotInterestedAction(input: unknown): Promise<ActionResult | (Extract<ActionResult, { ok: true }> & MarkResult)> {
  let result: MarkResult = { removedFromWant: false };
  const r = await run("write", async (u) => {
    result = await setNotInterested(db, u.id, input);
  });
  return r.ok ? { ...r, ...result } : r;
}

/** Bring a Not interested title back into discovery: { tmdbId, mediaType }. */
export async function unmarkNotInterestedAction(input: unknown): Promise<ActionResult> {
  return run("write", (u) => clearNotInterested(db, u.id, input));
}

/**
 * Undo of "Not interested" (the toast's Undo): { tmdbId, mediaType }. Deletes the mark and, if marking took the title off Want to watch, puts it back
 * exactly as it was (see `undoNotInterested`). Session user only; same write bucket.
 */
export async function undoNotInterestedAction(input: unknown): Promise<ActionResult> {
  return run("write", async (u) => {
    await undoNotInterested(db, u.id, input);
  });
}

/* ───────── settings / defaults ───────── */

/** The Settings page's Save. */
export async function saveSettings(input: unknown): Promise<SaveSettingsResult | Extract<ActionResult, { ok: false }>> {
  let result: SaveSettingsResult = { ok: true };
  const r = await run("settings", async (u) => {
    result = await saveSettingsToDb(db, u.id, input);
  });
  if (!r.ok) return r;
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Is this username free for me? Asked while typing (debounced) on /welcome and in Settings; save checks again. */
export async function checkHandleAction(raw: unknown): Promise<HandleCheck | Extract<ActionResult, { ok: false }>> {
  let result: HandleCheck = { status: "invalid", message: "Something went wrong." };
  const r = await run("handleCheck", async (u) => {
    result = await checkHandle(db, u.id, typeof raw === "string" ? raw : "");
  });
  return r.ok ? result : r;
}

/** /welcome: save the display name and username a new user picked. */
export async function saveWelcomeAction(input: unknown): Promise<SaveSettingsResult | Extract<ActionResult, { ok: false }>> {
  let result: SaveSettingsResult = { ok: true };
  const r = await run("settings", async (u) => {
    result = await saveWelcome(db, u.id, input);
  });
  if (!r.ok) return r;
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** "Save as default" on the home page: the page's services / language / minimums become the profile. */
export async function saveDefaults(prefs: Prefs): Promise<ActionResult> {
  return run("settings", (u) => saveDefaultPrefs(db, u.id, prefs));
}

/** Delete the account and everything attached to it (sessions, settings, shelves, ratings, reviews, notifications cascade). */
export async function deleteAccount(): Promise<ActionResult> {
  return run("account", async (u) => {
    // Sign out first (clears the cookie); then the user row goes and the rest cascades.
    const auth = getAuth();
    if (auth) await auth.api.signOut({ headers: await headers() }).catch(() => {});
    await db.delete(user).where(eq(user.id, u.id));
    revalidatePath("/", "layout");
  });
}

/* ───────── notifications ───────── */

export async function markNotificationsRead(): Promise<ActionResult> {
  // No revalidation: the page keeps showing which ones were new, and the header clears its own badge.
  return run("write", (u) => markAllRead(db, u.id));
}
