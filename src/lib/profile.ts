import "server-only";
import { eq } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { prefsToProfile, profileIsEmpty, profileToPrefs } from "./defaults";
import type { Prefs } from "./prefs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { userSettings } = schema;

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
