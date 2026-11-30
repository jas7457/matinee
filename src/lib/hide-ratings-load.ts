import { eq } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = PgDatabase<any, typeof schema>;

/** Has this user turned on "Hide ratings" (spoiler-free browsing)? No settings row = off. One primary-key read; session-free (the caller passes the session's user id). */
export async function loadHideRatings(d: AnyDb, userId: string): Promise<boolean> {
  const [r] = await d.select({ on: schema.userSettings.hideRatings }).from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  return r?.on ?? false;
}
