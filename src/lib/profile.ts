import "server-only";
import { eq, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { prefsToProfile, profileIsEmpty, profileToPrefs } from "./defaults";
import { BUILTIN_RELEASED, DEFAULT_THRESHOLDS, formatReleased, parseReleased, sameReleased } from "./movie-filters";
import type { Prefs } from "./prefs";
import { cleanLine, handleShape, RESERVED_HANDLES, settingsInput, welcomeInput } from "./validation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userSettings, user } = schema;

/**
 * A signed-in user's defaults: their profile if it has anything in it; otherwise the cookie prefs, which are copied into
 * the profile at the same time (once: afterwards the profile is not empty and the cookie is ignored).
 */
export async function loadOrMigrateProfile(db: Db, userId: string, cookie: Prefs): Promise<Prefs> {
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  if (!profileIsEmpty(row)) return profileToPrefs(row);
  if (Object.keys(cookie).length === 0) return {};
  const values = prefsToProfile(cookie);
  if (row) await db.update(userSettings).set({ ...values, updatedAt: new Date() }).where(eq(userSettings.userId, userId));
  else await db.insert(userSettings).values({ userId, ...values }).onConflictDoNothing();
  return cookie;
}

const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
};

/** A handle candidate from a display name: "Ada Lovelace" → "ada_lovelace". Always valid and never reserved. */
export function handleFromName(name: string): string {
  let h = cleanLine(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  if (h.length < 3) h = (h + "movie_fan").slice(0, 20);
  return RESERVED_HANDLES.has(h) ? `${h.slice(0, 15)}_fan` : h;
}

/** Give the user a unique @handle if they have none (at sign-up; a name clash gets a number suffix). Returns the handle. */
export async function ensureHandle(db: Db, userId: string, name: string): Promise<string> {
  const [row] = await db.select({ handle: userSettings.handle }).from(userSettings).where(eq(userSettings.userId, userId));
  if (row?.handle) return row.handle;
  const base = handleFromName(name);
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base.slice(0, 15)}_${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      const [r] = await db
        .insert(userSettings)
        .values({ userId, handle: candidate })
        .onConflictDoUpdate({ target: userSettings.userId, set: { handle: sql`coalesce(${userSettings.handle}, excluded.handle)` } })
        .returning({ handle: userSettings.handle });
      return r.handle!;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new Error("Couldn't pick a handle");
}

export type HandleCheck =
  | { status: "available" | "yours"; handle: string }
  | { status: "taken" | "reserved" | "invalid"; handle?: string; message: string };

/**
 * Can this user have this handle? "yours" = it's already theirs (a reserved word the owner was given stays theirs).
 * Used while typing (/welcome, Settings) and again on save, where the unique index is the final word.
 */
export async function checkHandle(db: Db, userId: string, raw: unknown): Promise<HandleCheck> {
  const parsed = handleShape.safeParse(raw);
  if (!parsed.success) return { status: "invalid", message: parsed.error.issues[0]?.message ?? "3–20 characters: a–z, 0–9 and _" };
  const h = parsed.data;
  const [owner] = await db.select({ id: userSettings.userId }).from(userSettings).where(eq(userSettings.handle, h));
  if (owner?.id === userId) return { status: "yours", handle: h };
  if (RESERVED_HANDLES.has(h)) return { status: "reserved", handle: h, message: "That username is reserved" };
  if (owner) return { status: "taken", handle: h, message: "That username is taken" };
  return { status: "available", handle: h };
}

/** The user's handle and whether they picked it themselves (else /welcome asks them once, after sign-in). */
export async function getHandleState(db: Db, userId: string): Promise<{ handle: string | null; chosen: boolean }> {
  const [r] = await db.select({ handle: userSettings.handle, chosenAt: userSettings.handleChosenAt }).from(userSettings).where(eq(userSettings.userId, userId));
  return { handle: r?.handle ?? null, chosen: !!r?.chosenAt };
}

/** /welcome: the display name and username a new user picked. Same rules as Settings. */
export async function saveWelcome(db: Db, userId: string, raw: unknown): Promise<SaveSettingsResult> {
  const parsed = welcomeInput.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error.issues) };
  const { name, handle } = parsed.data;
  const c = await checkHandle(db, userId, handle);
  if ("message" in c) return { ok: false, errors: { handle: c.message } };
  const now = new Date();
  try {
    await db
      .insert(userSettings)
      .values({ userId, handle, handleChosenAt: now })
      .onConflictDoUpdate({ target: userSettings.userId, set: { handle, handleChosenAt: now, updatedAt: now } });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, errors: { handle: "That username is taken" } };
    throw e;
  }
  await db.update(user).set({ name, updatedAt: now }).where(eq(user.id, userId));
  return { ok: true };
}

function issuesToErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
  return errors;
}

export type SaveSettingsResult = { ok: true } | { ok: false; errors: Record<string, string> };

/** Settings page Save: validates everything (see validation.ts), then writes the profile, display name and handle. */
export async function saveSettings(db: Db, userId: string, raw: unknown): Promise<SaveSettingsResult> {
  const parsed = settingsInput.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: issuesToErrors(parsed.error.issues) };
  const { name, handle, services, languages, released, minCritics, minAudience, minVotes, hideRatings, shelvesVisibility, friendsVisibility, defaultReviewVisibility } = parsed.data;
  if (handle !== undefined) {
    const c = await checkHandle(db, userId, handle);
    if ("message" in c) return { ok: false, errors: { handle: c.message } };
  }
  const values = {
    services,
    languages,
    // The built-in range is stored as "not set" (NULL); omitted = unchanged.
    ...(released !== undefined ? { released: sameReleased(released, BUILTIN_RELEASED) ? null : formatReleased(parseReleased(released)) } : {}),
    minCritics,
    minAudience,
    minVotes,
    ...(hideRatings !== undefined ? { hideRatings } : {}),
    ...(handle !== undefined ? { handle, handleChosenAt: new Date() } : {}),
    ...(shelvesVisibility !== undefined ? { shelvesVisibility } : {}),
    ...(friendsVisibility !== undefined ? { friendsVisibility } : {}),
    ...(defaultReviewVisibility !== undefined ? { defaultReviewVisibility } : {}),
    updatedAt: new Date(),
  };
  try {
    await db.insert(userSettings).values({ userId, ...values }).onConflictDoUpdate({ target: userSettings.userId, set: values });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, errors: { handle: "That username is taken" } };
    throw e;
  }
  if (name !== undefined) await db.update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, userId));
  return { ok: true };
}

/** "Save as default" on the home page: the page's pref filters become the profile (built-in values stored explicitly). */
export async function saveDefaultPrefs(db: Db, userId: string, prefs: Prefs): Promise<void> {
  const p = prefsToProfile(prefs && typeof prefs === "object" ? prefs : {});
  const parsed = settingsInput.parse({
    services: p.services ?? [],
    languages: p.languages ?? ["en"],
    minCritics: p.minCritics ?? DEFAULT_THRESHOLDS.minCritics,
    minAudience: p.minAudience ?? DEFAULT_THRESHOLDS.minAudience,
    minVotes: p.minVotes ?? DEFAULT_THRESHOLDS.minVotes,
  });
  const values = { services: parsed.services, languages: parsed.languages, released: p.released, minCritics: parsed.minCritics, minAudience: parsed.minAudience, minVotes: parsed.minVotes, updatedAt: new Date() };
  await db.insert(userSettings).values({ userId, ...values }).onConflictDoUpdate({ target: userSettings.userId, set: values });
}

/** Who may see my shelves, and the visibility a new review starts with (defaults: friends). */
export async function getPrivacy(db: Db, userId: string): Promise<{ shelvesVisibility: schema.WatchlistVisibility; friendsVisibility: schema.WatchlistVisibility; defaultReviewVisibility: schema.ReviewVisibility }> {
  const [r] = await db
    .select({ shelvesVisibility: userSettings.shelvesVisibility, friendsVisibility: userSettings.friendsVisibility, defaultReviewVisibility: userSettings.defaultReviewVisibility })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return r ?? { shelvesVisibility: "friends", friendsVisibility: "friends", defaultReviewVisibility: "friends" };
}
