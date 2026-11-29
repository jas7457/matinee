"use server";

import { ZodError } from "zod";
import { db } from "@/db";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/session";
import { createView, deleteView, listViews, markSeen, moveView, renameView, setPinned, updateViewParams, type SavedView, type ViewError, getView } from "@/lib/saved-views";
import { addItems, createList, ListError } from "@/lib/lists";
import { LIST_LIMITS } from "@/lib/list-validation";
import { viewStats, viewTitleIds, type ViewStat } from "@/lib/smart-list-data";
import { getDefaults } from "@/lib/user-prefs";
import { makeListInput, viewCountsInput } from "@/lib/view-params";

/**
 * Saved views. Same rules as account-actions.ts: the user is ALWAYS the session's (no action takes a user id), input is validated
 * with zod in src/lib/view-params.ts, every write is rate limited (`views`), and failures come back as a result object.
 */
export type ViewActionResult<T = object> = ({ ok: true } & T) | { ok: false; signedIn: boolean; code: ViewError["code"] | "error"; error: string; existing?: SavedView };

async function run<T extends object>(fn: (userId: string) => Promise<({ ok: true } & T) | ViewError>, bucket: "views" | "viewStats" | "viewSeen" | "lists" = "views"): Promise<ViewActionResult<T>> {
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
/** { ids }: how many titles match each of my smart lists and how many are new (a few at a time; only my own ids count). */
export async function viewStatsAction(input: unknown): Promise<ViewActionResult<{ stats: Record<string, ViewStat> }>> {
  return run<{ stats: Record<string, ViewStat> }>(async (userId) => {
    const { ids } = viewCountsInput.parse(input);
    const want = new Set(ids);
    const mine = (await listViews(db, userId)).filter((v) => want.has(v.id));
    const { prefs } = await getDefaults();
    return { ok: true as const, stats: await viewStats(db, userId, mine, prefs.services ?? "") };
  }, "viewStats");
}
/** { id }: "Make a list from these…": the list's first 100 titles as a new private list (a snapshot; it never changes by itself). → { slug } */
export async function makeListFromViewAction(input: unknown): Promise<ViewActionResult<{ slug: string; count: number }>> {
  return run<{ slug: string; count: number }>(async (userId) => {
    const { id } = makeListInput.parse(input);
    const v = await getView(db, userId, id);
    if (!v) return { ok: false as const, code: "notfound" as const, error: "That smart list no longer exists." };
    const { prefs } = await getDefaults();
    const { mediaType, ids } = await viewTitleIds(db, userId, v, prefs.services ?? "", 100);
    if (!ids.length) return { ok: false as const, code: "notfound" as const, error: "Nothing matches this smart list right now." };
    // One transaction: the list and its titles exist together or not at all (a failing batch, or the 100-lists cap, leaves nothing behind).
    // The titles come straight from our tables, so there is nothing to look up first.
    const slug = await db.transaction(async (tx) => {
      const { slug } = await createList(tx as unknown as typeof db, userId, { name: v.name });
      for (let i = 0; i < ids.length; i += LIST_LIMITS.addBatch) await addItems(tx as unknown as typeof db, userId, { slug, tmdbIds: ids.slice(i, i + LIST_LIMITS.addBatch), mediaType }, async () => "ok");
      return slug;
    });
    return { ok: true as const, slug, count: ids.length };
  }, "lists");
}
