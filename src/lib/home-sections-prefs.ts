import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { z } from "zod";
import * as schema from "@/db/schema";
import { cleanKeys, parseSectionsCookie, resolveSections, SECTIONS_COOKIE, STORED_KEYS, storedFromPrefs, type SectionPrefs, type StoredKey } from "./home-sections";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userSettings } = schema;

/** Settings / the carousel's ✕ → the ENABLED keys. Unknown keys are refused (not silently dropped), duplicates are fine. */
export const homeSectionsInput = z.object({ keys: z.array(z.enum(STORED_KEYS as [StoredKey, ...StoredKey[]])).max(STORED_KEYS.length * 2) });

/** The signed-in user's switches (no row / NULL = everything on). */
export async function getHomeSections(db: Db, userId: string): Promise<SectionPrefs> {
  const [row] = await db.select({ keys: userSettings.homeSections }).from(userSettings).where(eq(userSettings.userId, userId));
  return resolveSections(row?.keys);
}

/**
 * Save the enabled keys for this user (idempotent). Everything on is stored as NULL (the built-in default), so the default can change later
 * without touching rows. Returns the switches as saved. `raw` is validated here; the user id comes from the session only.
 */
export async function saveHomeSections(db: Db, userId: string, raw: unknown, now = new Date()): Promise<SectionPrefs> {
  const { keys } = homeSectionsInput.parse(raw);
  const clean = cleanKeys(keys);
  const prefs = resolveSections(clean);
  const stored = storedFromPrefs(prefs);
  await db
    .insert(userSettings)
    .values({ userId, homeSections: stored, updatedAt: now })
    .onConflictDoUpdate({ target: userSettings.userId, set: { homeSections: stored, updatedAt: now } });
  return prefs;
}

/** The switches for the page being rendered: the account's when signed in, else the cookie, else the built-in default. Call under Suspense after `await connection()`. */
export async function loadSectionPrefs(db: Db, userId: string | null): Promise<SectionPrefs> {
  if (userId) return getHomeSections(db, userId).catch(() => resolveSections(null));
  const jar = await cookies();
  return resolveSections(parseSectionsCookie(jar.get(SECTIONS_COOKIE)?.value));
}
