import { and, eq, lt, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { writeLimits } = schema;

export class RateLimitError extends Error {
  constructor() {
    super("Too many requests. Please wait a minute and try again.");
    this.name = "RateLimitError";
  }
}

/** Writes per user per minute, by kind. Simple fixed windows kept in Postgres, so it holds across serverless instances. */
export const WRITE_LIMITS = { write: 60, review: 10, settings: 20, account: 5 } as const;

/**
 * Count one write by this user and throw RateLimitError when they're over the limit for the current minute.
 * (A single atomic upsert: concurrent requests can't slip past the count.)
 */
export async function checkRate(db: Db, userId: string, bucket: keyof typeof WRITE_LIMITS, now = new Date()): Promise<void> {
  const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  const [row] = await db
    .insert(writeLimits)
    .values({ userId, bucket, windowStart, count: 1 })
    .onConflictDoUpdate({ target: [writeLimits.userId, writeLimits.bucket, writeLimits.windowStart], set: { count: sql`${writeLimits.count} + 1` } })
    .returning({ count: writeLimits.count });
  if (row.count === 1) {
    // First write of a window: sweep this user's old windows.
    await db.delete(writeLimits).where(and(eq(writeLimits.userId, userId), lt(writeLimits.windowStart, new Date(now.getTime() - 3_600_000))));
  }
  if (row.count > WRITE_LIMITS[bucket]) throw new RateLimitError();
}
