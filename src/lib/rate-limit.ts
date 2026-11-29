import { and, eq, lt, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { writeLimits } = schema;

export class RateLimitError extends Error {
  constructor() {
    super("Too many requests. Please wait a bit and try again.");
    this.name = "RateLimitError";
  }
}

/**
 * Writes per user per window, by kind (a minute, except `friendRequest`: an hour). Simple fixed windows kept in Postgres,
 * so it holds across serverless instances. `search` = people searches, `handleCheck` = username availability checks while typing, `views` = smart-list changes, `viewSeen` = a smart list's page recording that it was looked at, `viewReads` = the owner-only reads of the smart-list share box (who is invited, the friend picker that searches per keystroke), `lists` = list changes (create, add, remove, reorder, join…) and the Add-to-list picker, `tv` = episode / season check-offs, season ratings and notification settings (a binge marks many), `push` = turning push on / off for a device, removing a device and the test notification, `link` = looking up / approving a "Sign in with Safari instead" code (src/lib/app-link.ts).
 */
export const WRITE_LIMITS = { write: 60, review: 10, settings: 20, account: 5, search: 30, friendRequest: 20, handleCheck: 60, views: 30, viewSeen: 60, viewReads: 60, lists: 60, tv: 120, push: 10, link: 10 } as const;
const WINDOW_MS: Partial<Record<keyof typeof WRITE_LIMITS, number>> = { friendRequest: 3_600_000 };

/**
 * Count one write by this user and throw RateLimitError when they're over the limit for the current minute.
 * (A single atomic upsert: concurrent requests can't slip past the count.)
 */
export async function checkRate(db: Db, userId: string, bucket: keyof typeof WRITE_LIMITS, now = new Date()): Promise<void> {
  const win = WINDOW_MS[bucket] ?? 60_000;
  const windowStart = new Date(Math.floor(now.getTime() / win) * win);
  const [row] = await db
    .insert(writeLimits)
    .values({ userId, bucket, windowStart, count: 1 })
    .onConflictDoUpdate({ target: [writeLimits.userId, writeLimits.bucket, writeLimits.windowStart], set: { count: sql`${writeLimits.count} + 1` } })
    .returning({ count: writeLimits.count });
  if (row.count === 1) {
    // First write of a window: sweep this user's old windows.
    await db.delete(writeLimits).where(and(eq(writeLimits.userId, userId), lt(writeLimits.windowStart, new Date(now.getTime() - 2 * 3_600_000))));
  }
  if (row.count > WRITE_LIMITS[bucket]) throw new RateLimitError();
}
