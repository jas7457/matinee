/** Per-day MDBList call counters in `sync_state` (`{ date, count }`, UTC days; a new day starts over). Shared by every sync pass. */
import { eq, sql } from "drizzle-orm";
import { syncState } from "../db/schema";
import type { SyncDb } from "./run";

export type Usage = { date: string; count: number };
export const utcToday = () => new Date().toISOString().slice(0, 10);

/** Today's value of a counter (0 when it is from an earlier day or missing). */
export async function readUsage(db: SyncDb, key: string, today = utcToday()): Promise<Usage> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, key));
  const u = row?.value as Usage | null | undefined;
  return u && u.date === today ? u : { date: today, count: 0 };
}

/** Atomically add `n` calls to a counter (one upsert, so concurrent writers never lose each other's calls) and return the new value. */
export async function addUsage(db: SyncDb, key: string, n: number, today = utcToday()): Promise<Usage> {
  const [row] = await db
    .insert(syncState)
    .values({ key, value: { date: today, count: n } })
    .onConflictDoUpdate({
      target: syncState.key,
      set: {
        value: sql`case when ${syncState.value}->>'date' = ${today}
          then jsonb_build_object('date', ${today}::text, 'count', coalesce((${syncState.value}->>'count')::int, 0) + ${n}::int)
          else jsonb_build_object('date', ${today}::text, 'count', ${n}::int) end`,
        updatedAt: new Date(),
      },
    })
    .returning({ value: syncState.value });
  return row.value as Usage;
}
