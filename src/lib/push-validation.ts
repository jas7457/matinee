/** Validation of everything the push actions accept (zod; unknown keys such as a smuggled `userId` are dropped). No I/O. */
import { z } from "zod";

/** Push services a browser can hand us (FCM for Chrome / Edge / Android, Apple, Mozilla, Windows). We POST to the endpoint, so only these hosts are accepted (no SSRF to anywhere else). */
const PUSH_HOST_SUFFIXES = ["googleapis.com", "push.apple.com", "push.services.mozilla.com", "notify.windows.com"];

export function isPushEndpoint(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  const host = u.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

const b64url = /^[A-Za-z0-9_-]+={0,2}$/;
/** What `PushSubscription.toJSON()` gives: { endpoint, keys: { p256dh, auth } }. */
export const pushSubscribeInput = z.object({
  endpoint: z.string().max(2048).refine(isPushEndpoint, "That isn’t a push service address."),
  keys: z.object({ p256dh: z.string().min(40).max(200).regex(b64url), auth: z.string().min(8).max(64).regex(b64url) }),
});
export type PushSubscribeInput = z.infer<typeof pushSubscribeInput>;

/** Unsubscribe the device (by its endpoint, which only the browser itself knows) or remove a listed device by id. */
export const pushUnsubscribeInput = z.object({ endpoint: z.string().max(2048).refine(isPushEndpoint) });
export const pushRemoveInput = z.object({ id: z.uuid() });

/** The service worker's "this push was tapped": the notification to mark read (always the session user's own; unknown keys dropped). */
export const markNotificationReadInput = z.object({ id: z.uuid() });
