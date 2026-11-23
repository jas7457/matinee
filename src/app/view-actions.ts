"use server";

import { ZodError } from "zod";
import { db } from "@/db";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";
import { createView, deleteView, moveView, renameView, updateViewParams, type SavedView, type ViewError } from "@/lib/saved-views";

/**
 * Saved views. Same rules as account-actions.ts: the user is ALWAYS the session's (no action takes a user id), input is validated
 * with zod in src/lib/view-params.ts, every write is rate limited (`views`), and failures come back as a result object.
 */
export type ViewActionResult<T = object> = ({ ok: true } & T) | { ok: false; signedIn: boolean; code: ViewError["code"] | "error"; error: string; existing?: SavedView };

async function run<T extends object>(fn: (userId: string) => Promise<({ ok: true } & T) | ViewError>): Promise<ViewActionResult<T>> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, code: "error", error: "Sign in to save views." };
  try {
    await checkRate(db, u.id, "views");
    const r = await fn(u.id);
    return r.ok ? r : { ...r, signedIn: true };
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, signedIn: true, code: "error", error: e.message };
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
