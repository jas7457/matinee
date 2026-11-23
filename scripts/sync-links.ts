/**
 * Fetch direct watch links (Streaming Availability API). Spends at most today's allowance of the monthly quota.
 * Usage: pnpm sync:links [--max-calls=N]
 * Without a flag it spends today's allowance (like the cron). With --max-calls=N it spends up to N calls now,
 * ignoring the daily allowance (backfill), but never the monthly reserve.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import type { SyncDb } from "../src/sync/run";
import { runLinksSync } from "../src/sync/links";

async function main() {
  const arg = process.argv.find((a) => a.startsWith("--max-calls="));
  const maxCalls = arg ? Number(arg.split("=")[1]) : undefined;
  const db = createDb() as unknown as SyncDb;
  const s = await runLinksSync(db, { maxCalls, ignoreDailyAllowance: maxCalls !== undefined, deadline: Date.now() + 30 * 60_000 });
  console.log(JSON.stringify(s, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
