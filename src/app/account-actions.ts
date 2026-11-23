"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { user, userSettings } from "@/db/schema";
import { getAuth } from "@/lib/auth";
import { prefsToProfile } from "@/lib/defaults";
import { markAllRead } from "@/lib/notifications";
import { type Prefs } from "@/lib/prefs";
import { getSessionUser } from "@/lib/session";
import { syncMovie, type SyncDb } from "@/sync/run";
import { addToWatchlist, removeFromWatchlist, validMovieId } from "@/lib/watchlist";
import { headers } from "next/headers";

async function requireUser() {
  const u = await getSessionUser();
  if (!u) throw new Error("Not signed in");
  return u;
}

/* ───────── settings / defaults ───────── */

const KEY = /^[a-z0-9][a-z0-9_-]{0,60}$/;
const LANG = /^[a-z]{2,3}$/;
const clampInt = (v: unknown, max: number) => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : Math.min(max, Math.max(0, Math.round(n)));
};

export type SettingsInput = {
  name?: string;
  services: string[];
  /** [] = any language. */
  languages: string[];
  minCritics: number;
  minAudience: number;
  minVotes: number;
};

/** The Settings page's Save. */
export async function saveSettings(input: SettingsInput): Promise<{ ok: true }> {
  const u = await requireUser();
  const values = {
    services: [...new Set((input.services ?? []).filter((k) => typeof k === "string" && KEY.test(k)))].slice(0, 100),
    languages: [...new Set((input.languages ?? []).filter((l) => typeof l === "string" && LANG.test(l)))].slice(0, 40),
    minCritics: clampInt(input.minCritics, 100000),
    minAudience: clampInt(input.minAudience, 10000000),
    minVotes: clampInt(input.minVotes, 10000000),
    updatedAt: new Date(),
  };
  await db.insert(userSettings).values({ userId: u.id, ...values }).onConflictDoUpdate({ target: userSettings.userId, set: values });
  const name = input.name?.trim().slice(0, 80);
  if (name) await db.update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, u.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

/** "Save as default" on the home page: the page's services / language / minimums become the profile. */
export async function saveDefaults(prefs: Prefs): Promise<{ ok: true }> {
  const u = await requireUser();
  const p = prefsToProfile(prefs && typeof prefs === "object" ? prefs : {});
  // An empty cookie-style Prefs still means "I chose the built-in values": store them explicitly so the profile isn't "empty".
  const values = {
    services: (p.services ?? []).filter((k) => KEY.test(k)).slice(0, 100),
    languages: (p.languages ?? ["en"]).filter((l) => LANG.test(l)).slice(0, 40),
    minCritics: p.minCritics ?? 20,
    minAudience: p.minAudience ?? 500,
    minVotes: p.minVotes ?? 1000,
    updatedAt: new Date(),
  };
  await db.insert(userSettings).values({ userId: u.id, ...values }).onConflictDoUpdate({ target: userSettings.userId, set: values });
  return { ok: true };
}

/** Delete the account and everything attached to it (sessions, settings, watchlist, notifications cascade). */
export async function deleteAccount(): Promise<{ ok: true }> {
  const u = await requireUser();
  const auth = getAuth();
  // Sign out first (clears the cookie); then the user row goes and the rest cascades.
  if (auth) await auth.api.signOut({ headers: await headers() }).catch(() => {});
  await db.delete(user).where(eq(user.id, u.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

/* ───────── watchlist ───────── */

/** Save (on = true) or un-save a movie. Any TMDB movie id works. Signed out → { signedIn: false } (the UI goes to sign-in). */
export async function setSaved(tmdbId: number, on: boolean): Promise<{ signedIn: boolean; saved: boolean }> {
  const u = await getSessionUser();
  if (!u) return { signedIn: false, saved: false };
  if (!validMovieId(tmdbId)) throw new Error("Invalid movie");
  if (on) await addToWatchlist(db, u.id, tmdbId, (id) => syncMovie(db as unknown as SyncDb, id));
  else await removeFromWatchlist(db, u.id, tmdbId);
  revalidatePath("/watchlist");
  return { signedIn: true, saved: on };
}

/* ───────── notifications ───────── */

export async function markNotificationsRead(): Promise<void> {
  const u = await requireUser();
  // No revalidation: the page keeps showing which ones were new, and the header clears its own badge.
  await markAllRead(db, u.id);
}
