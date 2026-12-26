import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { getAuth } from "./auth";

export type SessionUser = { id: string; name: string; email: string; image: string | null };

/**
 * The signed-in user (null when signed out, or when accounts aren't configured). Reads request headers, so call it
 * under a Suspense boundary after `await connection()`. Cached per request.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const auth = getAuth();
  if (!auth) return null;
  try {
    // Read only: a render can't rewrite the cookie, so renewing here would move the row's expiry but not the cookie's.
    // The browser renews both through /api/auth/get-session (SessionKeepAlive, src/lib/session-refresh.ts).
    const s = await auth.api.getSession({ headers: await headers(), query: { disableRefresh: true } });
    return s ? { id: s.user.id, name: s.user.name, email: s.user.email, image: s.user.image ?? null } : null;
  } catch (err) {
    console.error("session lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
});
