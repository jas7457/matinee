import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "@/db";
import { loadCountry } from "./country-load";
import { COUNTRY_COOKIE, DEFAULT_COUNTRY, effectiveCountry, type CountryCode } from "./countries";
import { getSessionUser } from "./session";

export { loadCountry };

/**
 * The country whose streaming availability and release dates this request shows: a signed-in user's setting (their `matinee_country`
 * cookie while they have not chosen one), a signed-out visitor's cookie, else the default. Always a selectable country. Cached per request.
 * Reads the session and cookies, so call it under Suspense after `connection()`, like `getDefaults()`.
 */
export const getCountry = cache(async (): Promise<CountryCode> => {
  const [user, jar] = await Promise.all([getSessionUser(), cookies()]);
  const cookie = jar.get(COUNTRY_COOKIE)?.value;
  if (!user) return effectiveCountry(cookie);
  try {
    return await loadCountry(db, user.id, cookie);
  } catch (err) {
    console.error("country lookup failed:", err instanceof Error ? err.message : err);
    return DEFAULT_COUNTRY;
  }
});
