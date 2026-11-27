"use server";

import { db } from "@/db";
import { approveLink, lookupLink } from "@/lib/app-link";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";

/**
 * /link ("Sign in with Safari instead", see src/lib/app-link.ts). Server actions (Next's origin check = CSRF); the person approving is ALWAYS the
 * session user, rate limited per user, and a wrong / expired / used code gets one generic answer so codes can't be probed.
 */
export type LinkLookup = { ok: true; device: string; name: string } | { ok: false; signedIn: boolean; error: string };
export type LinkApproval = { ok: true } | { ok: false; signedIn: boolean; error: string };

const BAD_CODE = "That code didn’t work. It may have expired: start again in the app.";

export async function lookupLinkAction(code: unknown): Promise<LinkLookup> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in first." };
  try {
    await checkRate(db, u.id, "link");
    const found = await lookupLink(db, code);
    return found ? { ok: true, device: found.device, name: u.name } : { ok: false, signedIn: true, error: BAD_CODE };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, signedIn: true, error: e.message };
    console.error("link lookup failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}

export async function approveLinkAction(code: unknown): Promise<LinkApproval> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in first." };
  try {
    await checkRate(db, u.id, "link");
    return (await approveLink(db, u.id, code)) ? { ok: true } : { ok: false, signedIn: true, error: BAD_CODE };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, signedIn: true, error: e.message };
    console.error("link approval failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}
