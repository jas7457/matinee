import { and, eq, isNull, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { effectiveCountry, parseCountry, type CountryCode } from "./countries";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/**
 * "Available when saved" is judged in the person's country, so a country change re-judges the titles somebody still waits for (want to
 * watch, not notified): what is streamable in the new country is no news there, what is not becomes a title to wait for. Without this the
 * next sync would announce a burst of "now streaming" for titles that were simply already on a service in the new country.
 */
export async function rejudgeWaitingTitles(db: Db, userId: string, country: CountryCode): Promise<void> {
  const here = sql`coalesce((select c.is_available from title_country c where c.media_type = ${schema.userTitles.mediaType} and c.tmdb_id = ${schema.userTitles.tmdbId} and c.country = ${country}), false)`;
  await db
    .update(schema.userTitles)
    .set({ availableAtAdd: here as never })
    .where(and(eq(schema.userTitles.userId, userId), eq(schema.userTitles.status, "want_to_watch"), isNull(schema.userTitles.notifiedAt), sql`${schema.userTitles.availableAtAdd} is distinct from ${here}`));
}

/**
 * The country a signed-in user chose (NULL = never chose). A person who only ever chose while signed out has just the cookie: its country
 * is copied onto the account the first time we see it (like the filter prefs cookie), so browsing and notifications agree. Always a
 * selectable country.
 */
export async function loadCountry(db: Db, userId: string, cookieValue?: string | null): Promise<CountryCode> {
  const [row] = await db.select({ country: schema.userSettings.country }).from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  const chosen = parseCountry(row?.country);
  if (chosen) return effectiveCountry(chosen);
  const fromCookie = parseCountry(cookieValue);
  if (fromCookie && effectiveCountry(fromCookie) === fromCookie) {
    // Only an empty choice is filled (never overwrites one made meanwhile on another device).
    await db.insert(schema.userSettings).values({ userId, country: fromCookie }).onConflictDoUpdate({ target: schema.userSettings.userId, set: { country: fromCookie, updatedAt: new Date() }, setWhere: isNull(schema.userSettings.country) });
    await rejudgeWaitingTitles(db, userId, fromCookie);
    return fromCookie;
  }
  return effectiveCountry(fromCookie);
}

/** Save the choice (an unknown / unselectable country is refused). */
export async function saveCountry(db: Db, userId: string, value: unknown): Promise<{ ok: true; country: CountryCode } | { ok: false }> {
  const c = parseCountry(value);
  if (!c || effectiveCountry(c) !== c) return { ok: false };
  await db.insert(schema.userSettings).values({ userId, country: c }).onConflictDoUpdate({ target: schema.userSettings.userId, set: { country: c, updatedAt: new Date() } });
  await rejudgeWaitingTitles(db, userId, c);
  return { ok: true, country: c };
}
