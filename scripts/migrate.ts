/** Apply pending migrations in ./drizzle to the database (Neon or local PGlite). */
import { config } from "dotenv";
config({ path: ".env.local" });

import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "../src/db/client";

async function main() {
  const db = createDb();
  if (process.env.DATABASE_URL) {
    await migratePostgres(db as never, { migrationsFolder: "./drizzle" });
  } else {
    await migratePglite(db as never, { migrationsFolder: "./drizzle" });
  }
  console.log("Migrations applied.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
