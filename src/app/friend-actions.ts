"use server";

import { db } from "@/db";
import { blockUser, cancelRequest, muteFriend, removeFriend, respondToRequest, searchPeople, sendFriendRequest, SocialError, unblockUser, unmuteFriend, type Person, type RelState } from "@/lib/friends";
import { setFeedFriendReviews } from "@/lib/notification-prefs";
import { checkRate, RateLimitError, WRITE_LIMITS } from "@/lib/rate-limit";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { feedReviewsInput, handleInput, respondInput } from "@/lib/validation";
import { ZodError } from "zod";

/**
 * Social server actions. Like the others: Next's origin check on POSTs, the acting user ALWAYS comes from the session (never
 * from the input), people are addressed by @handle only, inputs are validated with zod, every write is rate limited per user,
 * and they return a result object instead of throwing.
 */
export type SocialResult<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; signedIn: boolean; error: string };

async function run<T>(bucket: keyof typeof WRITE_LIMITS, fn: (u: SessionUser) => Promise<T>): Promise<SocialResult<T>> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in to do that." };
  try {
    await checkRate(db, u.id, bucket);
    return { ok: true, ...(await fn(u)) };
  } catch (e) {
    if (e instanceof RateLimitError || e instanceof SocialError) return { ok: false, signedIn: true, error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, error: e.issues[0]?.message ?? "That doesn’t look right." };
    console.error("social action failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}

/** Type-ahead people search: { handle, name, image, state }, at most 20. */
export async function searchPeopleAction(query: unknown): Promise<SocialResult<{ people: (Person & { state: RelState })[] }>> {
  return run("search", async (u) => ({ people: await searchPeople(db, u.id, query) }));
}

/** Send a friend request to @handle (idempotent). */
export async function sendFriendRequestAction(input: unknown): Promise<SocialResult<{ state: RelState }>> {
  return run("friendRequest", (u) => sendFriendRequest(db, u.id, handleInput.parse(input ?? {}).handle));
}

/** Accept or decline a request someone sent ME: { handle, accept }. */
export async function respondToRequestAction(input: unknown): Promise<SocialResult<{ state: RelState }>> {
  return run("write", (u) => {
    const { handle, accept } = respondInput.parse(input ?? {});
    return respondToRequest(db, u.id, handle, accept);
  });
}

export async function cancelRequestAction(input: unknown): Promise<SocialResult<{ state: RelState }>> {
  return run("write", (u) => cancelRequest(db, u.id, handleInput.parse(input ?? {}).handle));
}

export async function removeFriendAction(input: unknown): Promise<SocialResult<{ state: RelState }>> {
  return run("write", (u) => removeFriend(db, u.id, handleInput.parse(input ?? {}).handle));
}

export async function blockUserAction(input: unknown): Promise<SocialResult> {
  return run("write", async (u) => {
    await blockUser(db, u.id, handleInput.parse(input ?? {}).handle);
    return {};
  });
}

export async function unblockUserAction(input: unknown): Promise<SocialResult> {
  return run("write", async (u) => {
    await unblockUser(db, u.id, handleInput.parse(input ?? {}).handle);
    return {};
  });
}

/** Mute / unmute a friend's activity and reviews (private; they never learn). { handle } → { muted }. */
export async function muteFriendAction(input: unknown): Promise<SocialResult<{ muted: true }>> {
  return run("write", (u) => muteFriend(db, u.id, handleInput.parse(input ?? {}).handle));
}

export async function unmuteFriendAction(input: unknown): Promise<SocialResult<{ muted: false }>> {
  return run("write", (u) => unmuteFriend(db, u.id, handleInput.parse(input ?? {}).handle));
}

/** "Show friends’ reviews in Activity": { enabled } → { enabled }. */
export async function setFeedFriendReviewsAction(input: unknown): Promise<SocialResult<{ enabled: boolean }>> {
  return run("settings", async (u) => {
    const { enabled } = feedReviewsInput.parse(input ?? {});
    await setFeedFriendReviews(db, u.id, enabled);
    return { enabled };
  });
}
