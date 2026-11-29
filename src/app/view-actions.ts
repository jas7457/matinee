"use server";

import { ZodError } from "zod";
import { db } from "@/db";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";
import { createView, deleteView, markSeen, moveView, renameView, setPinned, updateViewParams, type SavedView, type ViewError } from "@/lib/saved-views";
import { ListError, type InviteCandidate, type ListPerson } from "@/lib/lists";
import { inviteToView, setViewVisibility, uninviteFromView, viewInviteCandidates, viewInvitees } from "@/lib/shared-views";

/**
 * Saved views. Same rules as account-actions.ts: the user is ALWAYS the session's (no action takes a user id), input is validated
 * with zod in src/lib/view-params.ts, every write is rate limited (`views`), and failures come back as a result object.
 */
export type ViewActionResult<T = object> = ({ ok: true } & T) | { ok: false; signedIn: boolean; code: ViewError["code"] | "error"; error: string; existing?: SavedView };

async function run<T extends object>(fn: (userId: string) => Promise<({ ok: true } & T) | ViewError>, bucket: "views" | "viewSeen" | "viewReads" = "views"): Promise<ViewActionResult<T>> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, code: "error", error: "Sign in to use smart lists." };
  try {
    await checkRate(db, u.id, bucket);
    const r = await fn(u.id);
    return r.ok ? r : { ...r, signedIn: true };
  } catch (e) {
    if (e instanceof RateLimitError || e instanceof ListError) return { ok: false, signedIn: true, code: "error", error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, code: "error", error: e.issues[0]?.message ?? "That doesn't look right." };
    console.error("view action failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, code: "error", error: "Something went wrong. Please try again." };
  }
}

/** { scope, name, params, replace? } */
export async function saveViewAction(input: unknown) {
  return run((id) => createView(db, id, input));
}
/** { id, name } */
export async function renameViewAction(input: unknown) {
  return run((id) => renameView(db, id, input));
}
/** { id, params }: "Update to current filters". */
export async function updateViewAction(input: unknown) {
  return run((id) => updateViewParams(db, id, input));
}
/** { id } */
export async function deleteViewAction(input: unknown) {
  return run((id) => deleteView(db, id, input));
}
/** { id, direction: "up" | "down" } */
export async function moveViewAction(input: unknown) {
  return run((id) => moveView(db, id, input));
}
/** { id, pinned }: pin to the page's filter bar (3 per page at most) or unpin. */
export async function pinViewAction(input: unknown) {
  return run((id) => setPinned(db, id, input));
}
/** { id }: the owner looked at the list's page, so what arrives after today is new next time. Called by the page's client, never by a GET. */
export async function markViewSeenAction(input: unknown) {
  return run((id) => markSeen(db, id, input), "viewSeen");
}

/* ───────── sharing (owner only; the rules are in src/lib/shared-views.ts and smart-list-access.ts) ───────── */

/** { id, visibility }: who can open the smart list (private / invited / link / friends / public). → { view } */
export async function setViewVisibilityAction(input: unknown) {
  return run(async (userId) => ({ ok: true as const, view: await setViewVisibility(db, userId, input ?? {}) }));
}
/** { id }: the friends invited to this smart list (the share box). → { invited } */
export async function viewInviteesAction(input: unknown): Promise<ViewActionResult<{ invited: ListPerson[] }>> {
  return run(async (userId) => ({ ok: true as const, invited: await viewInvitees(db, userId, (input as { id?: unknown } | null)?.id) }), "viewReads");
}
/** { id, handles }: invite friends to view a "Specific friends" smart list. → { invited } */
export async function inviteViewFriendsAction(input: unknown) {
  return run(async (userId) => ({ ok: true as const, ...(await inviteToView(db, userId, input ?? {})) }));
}
/** { id, handle }: take a friend off the invites; they lose access at once. */
export async function uninviteViewFriendAction(input: unknown) {
  return run(async (userId) => {
    await uninviteFromView(db, userId, input ?? {});
    return { ok: true as const };
  });
}
/** { id, q?, offset? }: a page of my friends with a flag for the ones already invited (the invite picker). */
export async function viewInviteCandidatesAction(input: unknown): Promise<ViewActionResult<{ friends: InviteCandidate[]; hasMore: boolean }>> {
  return run(async (userId) => ({ ok: true as const, ...(await viewInviteCandidates(db, userId, input ?? {})) }), "viewReads");
}
