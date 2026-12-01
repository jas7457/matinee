/**
 * Bring a country online: `pnpm sync:country-bootstrap CA` re-reads every movie and show we hold once (resumable, run it again to
 * continue); `--finish` marks the country ready when its discovery has run too (see src/sync/country-bootstrap.ts for the sequence);
 * `--status` only prints where it stands; `--stamp-first-seen [--dry-run]` gives the available titles with no "first seen" day the
 * day tracking started (what `--finish` does; for a country that was finished before it did).
 */
import { config } from "dotenv";
config({ path: ".env.local" });
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { COUNTRIES, parseCountry } from "../src/lib/countries";
import { finishCountryBootstrap, repairCountry, runCountryBootstrap, stampBootstrappedFirstSeen } from "../src/sync/country-bootstrap";
import { syncMovie, type SyncDb } from "../src/sync/run";
import { syncShow } from "../src/sync/tv";

async function main() {
  const args = process.argv.slice(2);
  const country = parseCountry(args.find((a) => !a.startsWith("--")));
  if (!country) throw new Error(`Usage: pnpm sync:country-bootstrap <${Object.keys(COUNTRIES).join("|")}> [--finish|--status|--repair|--stamp-first-seen [--dry-run]]`);
  const db = createDb() as unknown as SyncDb;
  const counts = async () =>
    (await db.execute(sql`select media_type, count(*) filter (where is_available) as available, count(*) filter (where is_listed) as listed, count(*) as rows from title_country where country = ${country} group by media_type`)) as unknown;
  if (args.includes("--status")) {
    console.log(JSON.stringify(await counts()));
    process.exit(0);
  }
  if (args.includes("--repair")) {
    console.log("repaired:", await repairCountry(db, country, syncMovie, (d, id) => syncShow(d, id), { deadline: Date.now() + 60 * 60_000, chunk: 12 }));
    process.exit(0);
  }
  if (args.includes("--stamp-first-seen")) {
    const tracking = (await db.execute(sql`select value #>> '{}' as v from sync_state where key = ${`tracking_started:${country}`}`)) as unknown as { v: string }[] | { rows: { v: string }[] };
    const day = (Array.isArray(tracking) ? tracking : tracking.rows)[0]?.v;
    if (!day) throw new Error(`${country} has no tracking day yet: run --finish first`);
    const dryRun = args.includes("--dry-run");
    console.log(dryRun ? "would stamp:" : "stamped:", JSON.stringify(await stampBootstrappedFirstSeen(db, country, day, { dryRun })), "on or before", day);
    process.exit(0);
  }
  if (args.includes("--finish")) {
    console.log("finish:", JSON.stringify(await finishCountryBootstrap(db, country)));
    for (const t of ["availability", "show_availability", "title_country"]) await db.execute(sql.raw(`analyze ${t}`));
    console.log("rows:", JSON.stringify(await counts()));
    process.exit(0);
  }
  const t0 = Date.now();
  for (let i = 1; i <= 200; i++) {
    const s = await runCountryBootstrap(db, country, syncMovie, { deadline: Date.now() + 5 * 60_000, chunk: 12, syncShowFn: (d, id) => syncShow(d, id) });
    console.log(`run ${i}:`, JSON.stringify(s), `${Math.round((Date.now() - t0) / 1000)}s`);
    if (s.done) break;
  }
  console.log("rows:", JSON.stringify(await counts()));
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
