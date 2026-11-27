/**
 * Web push configuration. No `server-only`: the public key is needed in the browser (to subscribe), and the sync jobs (plain Node) use the
 * server half. The PUBLIC VAPID key is public by design (the browser sends it to the push service); the PRIVATE key (`VAPID_PRIVATE_KEY`) and
 * `VAPID_SUBJECT` only ever come from the environment (.env.local, GitHub Actions secrets, Vercel env vars), never from the repo.
 * `NEXT_PUBLIC_VAPID_PUBLIC_KEY` overrides the default below (it must be the pair of the private key).
 */
export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "BAjoZttDHHbW70BxudSll4XUhMMevHxvvfAAUc5Y0PoT-6--B1AQ_PWX8LRp_HxaCDuA0HqoM_D2MsCuUpsnSKo";

/** A bundle (a notification that grows during the day) pushes at most this often. */
export const BUNDLE_PUSH_THROTTLE_MS = 3 * 3_600_000;
/** Types whose row can be updated after it was pushed (new reviews / added movies): these are throttled. */
export const BUNDLE_TYPES: readonly string[] = ["friend_review", "list_items_added"];
/** A pending notification older than this is dropped instead of pushed late (a push about last week's news is noise). */
export const PUSH_MAX_AGE_MS = 2 * 86_400_000;
/** After this many failed sends in a row a device is dropped (a 404 / 410 drops it at once). */
export const PUSH_MAX_FAILURES = 5;
/** A device that failed recently is skipped for this long (doubles with every failure, up to a day). */
export const PUSH_BACKOFF_BASE_MS = 10 * 60_000;

/** Is the server able to send pushes (the private key and subject are set)? Request-time code checks this first and does nothing when false. */
export function pushConfigured(): boolean {
  return Boolean(process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
}
