/**
 * Push subscriptions (`push_subscriptions`), the database side. Everything is scoped to the user id the caller got from the session. The endpoint
 * and keys never leave the server: the settings list shows a label and a short `ref` (a hash of the endpoint, so a browser can recognise ITS row
 * without the server ever sending endpoints out). No `server-only` (the sync jobs share this through push-delivery.ts).
 */
import { createHash } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import type { PushSubscribeInput } from "./push-validation";

const { pushSubscriptions } = schema;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/** At most this many devices per user (the oldest goes when a new one is added). */
export const MAX_DEVICES = 10;

/** A short stable id of an endpoint, safe to show the owner: the browser computes the same from its own subscription (see `endpointRef` in push-client.ts). */
export const refOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex").slice(0, 16);

/** "iPhone · Safari", "Chrome on Mac": a coarse label from the User-Agent (the raw header is never stored). */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  const device = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android" : /Macintosh|Mac OS X/.test(s) ? "Mac" : /Windows/.test(s) ? "Windows" : /Linux|CrOS/.test(s) ? "Linux" : null;
  const browser = /Edg\//.test(s) ? "Edge" : /OPR\/|Opera/.test(s) ? "Opera" : /Firefox\/|FxiOS/.test(s) ? "Firefox" : /CriOS|Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : null;
  if (device && browser) return device === "iPhone" || device === "iPad" ? `${device} · ${browser}` : `${browser} on ${device}`;
  return device ?? browser ?? "Browser";
}

/** Add (or refresh) this device for the user. Re-subscribing the same endpoint updates its keys (and moves it to this user: a shared browser signed in as someone else). */
export async function saveSubscription(db: Db, userId: string, sub: PushSubscribeInput, userAgent: string | null, now = new Date()): Promise<PushDevice> {
  const label = deviceLabel(userAgent);
  const [row] = await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, label, createdAt: now })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, label, failureCount: 0, lastFailureAt: null } })
    .returning({ id: pushSubscriptions.id });
  // Keep the newest MAX_DEVICES.
  const mine = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).orderBy(asc(pushSubscriptions.createdAt));
  for (const old of mine.slice(0, Math.max(0, mine.length - MAX_DEVICES))) if (old.id !== row.id) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, old.id));
  return { id: row.id, label, ref: refOf(sub.endpoint), addedAt: now, lastSuccessAt: null, failing: false };
}

/** Remove this browser's subscription (by endpoint) - only if it is the user's. Returns whether a row went. */
export async function removeByEndpoint(db: Db, userId: string, endpoint: string): Promise<boolean> {
  const gone = await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint))).returning({ id: pushSubscriptions.id });
  return gone.length > 0;
}

/** Remove one of the user's listed devices. Someone else's id is simply "not found". */
export async function removeDevice(db: Db, userId: string, id: string): Promise<boolean> {
  const gone = await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.id, id))).returning({ id: pushSubscriptions.id });
  return gone.length > 0;
}

export type PushDevice = { id: string; label: string; ref: string; addedAt: Date; lastSuccessAt: Date | null; failing: boolean };

/** The user's devices (no endpoints or keys), oldest first. */
export async function listDevices(db: Db, userId: string): Promise<PushDevice[]> {
  const rows = await db
    .select({ id: pushSubscriptions.id, label: pushSubscriptions.label, endpoint: pushSubscriptions.endpoint, addedAt: pushSubscriptions.createdAt, lastSuccessAt: pushSubscriptions.lastSuccessAt, failures: pushSubscriptions.failureCount })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(asc(pushSubscriptions.createdAt));
  return rows.map((r) => ({ id: r.id, label: r.label, ref: refOf(r.endpoint), addedAt: r.addedAt, lastSuccessAt: r.lastSuccessAt, failing: r.failures >= 3 }));
}
