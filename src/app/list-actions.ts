"use server";

import { ZodError } from "zod";
import { db } from "@/db";
import {
  addItems,
  createList,
  deleteList,
  duplicateList,
  inviteCandidates,
  inviteFriends,
  joinList,
  leaveList,
  ListError,
  moveItem,
  pickerLists,
  regenerateToken,
  removeCollaborator,
  removeItem,
  setNote,
  uninviteFriend,
  updateList,
  type InviteCandidate,
  type ListSummary,
  type PickerList,
} from "@/lib/lists";
import { createListInput, pickerInput } from "@/lib/list-validation";
import { checkRate, RateLimitError } from "@/lib/rate-limit";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { ensureMovieBudgeted } from "@/sync/ondemand";
import { ensureShowBudgeted } from "@/sync/tv-ondemand";
import { z } from "zod";

/**
 * List server actions. Like the others: Next's origin check on POSTs, the acting user ALWAYS comes from the session (never from the
 * input), every input is validated with zod (src/lib/list-validation.ts), every call is rate limited per user (`lists`), and they
 * return a result object instead of throwing. Who may do what is decided in src/lib/lists.ts (src/lib/list-access.ts).
 */
export type ListResult<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; signedIn: boolean; error: string };

async function run<T>(fn: (u: SessionUser) => Promise<T>): Promise<ListResult<T>> {
  const u = await getSessionUser();
  if (!u) return { ok: false, signedIn: false, error: "Sign in to do that." };
  try {
    await checkRate(db, u.id, "lists");
    return { ok: true, ...(await fn(u)) };
  } catch (e) {
    if (e instanceof RateLimitError || e instanceof ListError) return { ok: false, signedIn: true, error: e.message };
    if (e instanceof ZodError) return { ok: false, signedIn: true, error: e.issues[0]?.message ?? "That doesn’t look right." };
    console.error("list action failed:", e instanceof Error ? e.message : e);
    return { ok: false, signedIn: true, error: "Something went wrong. Please try again." };
  }
}

const ensure = (id: number, mediaType: "movie" | "tv" = "movie") => (mediaType === "tv" ? ensureShowBudgeted(db, id) : ensureMovieBudgeted(db, id));

/** { name, description?, ranked?, visibility?, collaborative? } → { slug } */
export async function createListAction(input: unknown) {
  return run((u) => createList(db, u.id, input ?? {}));
}

/** { slug, name?, description?, ranked?, visibility?, collaborative?, coverMovieId? } */
export async function updateListAction(input: unknown): Promise<ListResult<{ list: ListSummary }>> {
  return run(async (u) => ({ list: await updateList(db, u.id, input ?? {}) }));
}

export async function deleteListAction(input: unknown) {
  return run(async (u) => {
    await deleteList(db, u.id, input ?? {});
    return {};
  });
}

/** → { token }: a new share token; old links stop working for new viewers and joiners. */
export async function regenerateLinkAction(input: unknown) {
  return run((u) => regenerateToken(db, u.id, input ?? {}));
}

/** { slug, token }: join a collaborative list through its share link. */
export async function joinListAction(input: unknown) {
  return run((u) => joinList(db, u.id, input ?? {}));
}

export async function leaveListAction(input: unknown) {
  return run(async (u) => {
    await leaveList(db, u.id, input ?? {});
    return {};
  });
}

/** { slug, handle } (owner) */
export async function removeCollaboratorAction(input: unknown) {
  return run(async (u) => {
    await removeCollaborator(db, u.id, input ?? {});
    return {};
  });
}

/** { slug, handles } (owner): invite friends to view a "Specific friends" list → { invited }. */
export async function inviteFriendsAction(input: unknown) {
  return run((u) => inviteFriends(db, u.id, input ?? {}));
}

/** { slug, handle } (owner): take a friend off the list's invites; they lose access at once. */
export async function uninviteFriendAction(input: unknown) {
  return run(async (u) => {
    await uninviteFriend(db, u.id, input ?? {});
    return {};
  });
}

/** { slug, q?, offset? } (owner) → a page of my friends (50) with a flag for the ones already invited, searched by name / @handle on the server (the invite picker). */
export async function inviteCandidatesAction(input: unknown): Promise<ListResult<{ friends: InviteCandidate[]; hasMore: boolean }>> {
  return run(async (u) => inviteCandidates(db, u.id, input ?? {}));
}

/** { slug, tmdbIds, note?, token? } → { added, total }. Movies we don't know yet are fetched within the on-demand budget. */
export async function addToListAction(input: unknown) {
  return run((u) => addItems(db, u.id, input ?? {}, ensure));
}

/** { name, tmdbId }: a new private list that starts with this movie (the picker's "New list…"). */
export async function createListWithMovieAction(input: unknown) {
  return run(async (u) => {
    const { name, tmdbId, mediaType } = z.object({ name: createListInput.shape.name, tmdbId: pickerInput.shape.tmdbId, mediaType: pickerInput.shape.mediaType }).parse(input ?? {});
    const { slug: s } = await createList(db, u.id, { name });
    try {
      await addItems(db, u.id, { slug: s, tmdbIds: [tmdbId], mediaType }, ensure);
    } catch (e) {
      await deleteList(db, u.id, { slug: s });
      throw e;
    }
    return { slug: s };
  });
}

/** { slug, tmdbId } */
export async function removeFromListAction(input: unknown) {
  return run(async (u) => {
    await removeItem(db, u.id, input ?? {});
    return {};
  });
}

/** { slug, tmdbId, note } → { note }. Empty text clears it. */
export async function setNoteAction(input: unknown) {
  return run((u) => setNote(db, u.id, input ?? {}));
}

/** { slug, tmdbId, to } (owner): move a movie to position `to` (0-based). */
export async function moveItemAction(input: unknown) {
  return run(async (u) => {
    await moveItem(db, u.id, input ?? {});
    return {};
  });
}

/** { slug, token? } → { slug }: a private copy of a list I can view. */
export async function duplicateListAction(input: unknown) {
  return run((u) => duplicateList(db, u.id, input ?? {}));
}

/** The picker's data for one movie: my lists and the ones I collaborate on, with a flag for those that already hold it. */
export async function listPickerAction(input: unknown): Promise<ListResult<{ lists: PickerList[] }>> {
  return run(async (u) => {
    const p = pickerInput.parse(input ?? {});
    return { lists: await pickerLists(db, u.id, p.tmdbId, p.mediaType) };
  });
}

export type { PickerList };
