/**
 * How long a sign-in lasts, and how it stays alive.
 *
 * A session lasts SESSION_DAYS and is renewed (database row + cookie, back to the full length) at most once every
 * SESSION_RENEW_DAYS while it is used, so you are only signed out after a whole SESSION_DAYS without opening Matinee.
 * Browsers cap cookies at about 400 days, so "forever" isn't possible; a year stays under the cap.
 *
 * Only a route handler can rewrite the cookie (server components can't set cookies), so page renders read the session
 * WITHOUT renewing it (`disableRefresh` in `session.ts`), and the browser renews it through `/api/auth/get-session`
 * (`SessionKeepAlive`), which updates the row and sends the fresh cookie together. Before this, renders moved the row's
 * expiry forward while the cookie kept its first 7 days, so everybody was signed out 7 days after signing in.
 */
export const SESSION_DAYS = 365;
export const SESSION_RENEW_DAYS = 1;

const DAY = 86_400_000;
export const KEEPALIVE_KEY = "matinee_session_ping";

/** True when this browser hasn't asked the server to renew the session recently (once per ~20 hours is plenty). */
export function keepAliveDue(lastPing: string | null, now: number): boolean {
  const at = lastPing ? Number(lastPing) : NaN;
  if (!Number.isFinite(at) || at > now) return true;
  return now - at >= DAY * SESSION_RENEW_DAYS * 0.8;
}
