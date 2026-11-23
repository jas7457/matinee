import "server-only";
import { cookies } from "next/headers";
import { db } from "@/db";
import { loadOrMigrateProfile } from "./profile";
import { parsePrefs, PREFS_COOKIE, type Prefs } from "./prefs";
import { getSessionUser, type SessionUser } from "./session";

/**
 * "My defaults" for the filters, in one place (home page, movie page): the profile when signed in, else the prefs cookie.
 * First time a signed-in user has no profile but does have cookie prefs, the cookie is copied into their profile.
 * Call under Suspense after `await connection()` (reads cookies and headers).
 */
export async function getDefaults(): Promise<{ prefs: Prefs; user: SessionUser | null }> {
  const [user, jar] = await Promise.all([getSessionUser(), cookies()]);
  const cookie = parsePrefs(jar.get(PREFS_COOKIE)?.value);
  if (!user) return { prefs: cookie, user };
  try {
    return { prefs: await loadOrMigrateProfile(db, user.id, cookie), user };
  } catch (err) {
    console.error("loading profile failed:", err instanceof Error ? err.message : err);
    return { prefs: cookie, user };
  }
}
