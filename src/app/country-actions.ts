"use server";

import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { COUNTRY_COOKIE, effectiveCountry, parseCountry, type CountryCode } from "@/lib/countries";
import { saveCountry } from "@/lib/country-load";
import { clientIp, createLimiter } from "@/lib/ip-rate-limit";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";

/** A few changes a minute per IP is plenty (a signed-out visitor has no account to rate-limit). */
const limiter = createLimiter(20, 60_000);
const YEAR = 365 * 24 * 3600;

export type CountryResult = { ok: true; country: CountryCode } | { ok: false; error: string };

/**
 * Choose the country whose streaming availability and release dates Matinee shows (Settings → Browsing, and the footer control). Only a
 * selectable country is accepted. Signed in: saved on the account (the session says who, never the request) and in the cookie; signed out:
 * the cookie only. The caller refreshes the page (`router.refresh()`); no path is revalidated here: that would drop the whole data cache for a visitor-triggered action.
 */
export async function setCountryAction(input: unknown): Promise<CountryResult> {
  const c = parseCountry(input);
  if (!c || effectiveCountry(c) !== c) return { ok: false, error: "That country isn’t available yet." };
  if (!limiter.hit(clientIp(await headers()))) return { ok: false, error: "Too many changes. Try again in a minute." };
  const user = await getSessionUser();
  try {
    if (user) {
      await checkRate(db, user.id, "settings");
      const saved = await saveCountry(db, user.id, c);
      if (!saved.ok) return { ok: false, error: "That country isn’t available yet." };
    }
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, error: e.message };
    console.error("setCountry failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  (await cookies()).set(COUNTRY_COOKIE, c, { maxAge: YEAR, path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  return { ok: true, country: c };
}
