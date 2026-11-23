import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * DATABASE_URL set   → real Postgres (Neon in production).
 * DATABASE_URL unset → local embedded Postgres (PGlite) stored in ./.pglite,
 *                      so local dev and tests need no database server.
 */
export function createDb() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const client = postgres(url, { prepare: false, max: 5 });
    return drizzlePostgres(client, { schema });
  }
  return drizzlePglite(process.env.PGLITE_DIR ?? "./.pglite", { schema });
}

export type Db = ReturnType<typeof createDb>;
