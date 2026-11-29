"use server";

import { ZodError } from "zod";
import { db } from "@/db";
import { saveHomeSections } from "@/lib/home-sections-prefs";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";
import type { StoredKey } from "@/lib/home-sections";
import { storedFromPrefs } from "@/lib/home-sections";

/**
 * Home sections (backlog #2): { keys } = the ENABLED keys (carousel, trending, popular, because, friends) → saved on the signed-in user's account.
 * The user comes from the session only (a smuggled `userId` is dropped by zod), unknown keys are refused, writes are rate limited (`settings`,
 * 20/min) and the answer is a result object. Signed-out visitors keep the choice in the `matinee_sections` cookie, written by the browser.
 */
export type SectionsResult = { ok: true; keys: StoredKey[] | null } | { ok: false; signedIn: boolean; error: string };

export async function setHomeSectionsAction(input: unknown): Promise<SectionsResult> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in to do that." };
  try {
    await checkRate(db, u.id, "settings");
    const prefs = await saveHomeSections(db, u.id, input);
    return { ok: true, keys: storedFromPrefs(prefs) };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, signedIn: true, error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, error: "That doesn’t look right." };
    console.error("home sections failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Couldn’t save. Please try again." };
  }
}
