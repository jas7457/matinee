"use server";

import { headers } from "next/headers";
import { ZodError } from "zod";
import { db } from "@/db";
import { setPushPref } from "@/lib/notification-prefs";
import { sendTestPush } from "@/lib/push-delivery";
import { pushConfigured } from "@/lib/push-config";
import { removeByEndpoint, removeDevice, saveSubscription, type PushDevice } from "@/lib/push-subscriptions";
import { pushRemoveInput, pushSubscribeInput, pushUnsubscribeInput, setPushPrefInput } from "@/lib/push-validation";
import { checkRate, RateLimitError, WRITE_LIMITS } from "@/lib/rate-limit";
import { getSessionUser, type SessionUser } from "@/lib/session";

/**
 * Web push server actions. Like the others: Next's origin check on POSTs, the acting user ALWAYS comes from the session (a smuggled `userId` is
 * dropped by zod), the endpoint must be a known push service (src/lib/push-validation.ts), every write is rate limited, results instead of throws.
 * Subscriptions are per user: nobody can add, list or remove another user's, and endpoints are never sent back to a browser.
 */
export type PushResult<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; signedIn: boolean; error: string };

async function run<T>(bucket: keyof typeof WRITE_LIMITS, fn: (u: SessionUser) => Promise<T>): Promise<PushResult<T>> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in to do that." };
  try {
    await checkRate(db, u.id, bucket);
    return { ok: true, ...(await fn(u)) };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, signedIn: true, error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, error: e.issues[0]?.message ?? "That doesn’t look right." };
    console.error("push action failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}

/** The browser's `PushSubscription.toJSON()` → this device is added (or refreshed). Returns the device as the settings list shows it (label and `ref`, no endpoint). */
export async function subscribePushAction(input: unknown): Promise<PushResult<{ device: PushDevice }>> {
  return run("push", async (u) => {
    const sub = pushSubscribeInput.parse(input ?? {});
    const ua = (await headers()).get("user-agent");
    return { device: await saveSubscription(db, u.id, sub, ua) };
  });
}

/** { endpoint } of THIS browser → its row is removed (only if it is mine). Idempotent. */
export async function unsubscribePushAction(input: unknown): Promise<PushResult> {
  return run("push", async (u) => {
    await removeByEndpoint(db, u.id, pushUnsubscribeInput.parse(input ?? {}).endpoint);
    return {};
  });
}

/** { id } of one of MY devices in the list → removed. Someone else's id changes nothing. */
export async function removePushDeviceAction(input: unknown): Promise<PushResult> {
  return run("push", async (u) => {
    await removeDevice(db, u.id, pushRemoveInput.parse(input ?? {}).id);
    return {};
  });
}

/** "Send test notification" to all of my devices → how many accepted it. `configured: false` = the server has no VAPID keys yet. */
export async function sendTestPushAction(): Promise<PushResult<{ sent: number; configured: boolean }>> {
  return run("push", async (u) => {
    const r = await sendTestPush(db, u.id);
    return { sent: r.sent, configured: pushConfigured() };
  });
}

/** The Push channel of one notification type: { type, enabled }. */
export async function setPushPrefAction(input: unknown): Promise<PushResult<{ type: string; enabled: boolean }>> {
  return run("settings", async (u) => {
    const i = setPushPrefInput.parse(input ?? {});
    await setPushPref(db, u.id, i.type as Parameters<typeof setPushPref>[2], i.enabled);
    return { type: i.type, enabled: i.enabled };
  });
}
