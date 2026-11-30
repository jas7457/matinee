/** Read-only: do the legacy US columns and title_country(US) agree? Usage: pnpm verify:country (exit code 1 when they differ). */
import { config } from "dotenv";
config({ path: ".env.local" });

import { createDb } from "../src/db/client";
import { verifyCountryParity } from "../src/sync/verify-country";
import type { SyncDb } from "../src/sync/run";

async function main() {
  const report = await verifyCountryParity(createDb() as unknown as SyncDb);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
