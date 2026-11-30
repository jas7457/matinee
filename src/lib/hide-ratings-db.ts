import "server-only";
import { cache } from "react";
import { db } from "@/db";
import { loadHideRatings } from "./hide-ratings-load";
import { getSessionUser } from "./session";

export { loadHideRatings };

/**
 * The signed-in user's "Hide ratings" setting (false when signed out: the setting is account-only). Cached per request, so every
 * page, card query and notification list asks the same question once. Reads the session, so call it under Suspense after `connection()`.
 * A failing lookup for a signed-in user says "hidden" (and logs): a spoiler shown by mistake can't be taken back, an empty score strip can.
 */
export const getHideRatings = cache(async (): Promise<boolean> => {
  const user = await getSessionUser();
  if (!user) return false;
  try {
    return await loadHideRatings(db, user.id);
  } catch (err) {
    console.error("hide-ratings lookup failed:", err instanceof Error ? err.message : err);
    return true;
  }
});
