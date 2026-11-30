import { eq } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { effectiveCountry, parseCountry, type CountryCode } from "./countries";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** The country a signed-in user chose (NULL = never chose: the cookie's choice, else the default). Always a selectable country. */
export async function loadCountry(db: Db, userId: string, cookieValue?: string | null): Promise<CountryCode> {
  const [row] = await db.select({ country: schema.userSettings.country }).from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  return effectiveCountry(parseCountry(row?.country) ?? cookieValue);
}

/** Save the choice (an unknown / unselectable country is refused). */
export async function saveCountry(db: Db, userId: string, value: unknown): Promise<{ ok: true; country: CountryCode } | { ok: false }> {
  const c = parseCountry(value);
  if (!c || effectiveCountry(c) !== c) return { ok: false };
  await db.insert(schema.userSettings).values({ userId, country: c }).onConflictDoUpdate({ target: schema.userSettings.userId, set: { country: c, updatedAt: new Date() } });
  return { ok: true, country: c };
}
