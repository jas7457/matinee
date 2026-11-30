import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { loadHideRatings } from "./hide-ratings-load";
import { isScoreSort, SCORE_PARAM_KEYS } from "./hide-ratings";
import type { ViewVisibility } from "./smart-list-access";
import { canonicalParams, deleteViewInput, MAX_PINNED_PER_SCOPE, MAX_VIEWS_PER_SCOPE, moveViewInput, pinViewInput, renameViewInput, saveViewInput, seenViewInput, updateViewInput, viewId, type ViewScope } from "./view-params";

const { savedViews, savedViewInvites } = schema;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;

/**
 * Everything here acts on `userId` ONLY: the caller passes the id of the signed-in user (from the session, never from the request
 * body), and every statement is scoped `where user_id = userId`, so one user can never read, rename, update, move or delete
 * another's views. All input goes through the zod schemas in view-params.ts first; all SQL is parameterized.
 */

/**
 * A smart list (a saved view) as the browser gets it (plain data, no user id). `seenAt` = ISO time of the owner's last look at its page
 * ("new" = arrived after that day). `pinned` = a pill in its page's filter bar.
 */
export type SavedView = { id: string; scope: ViewScope; name: string; params: Record<string, string>; pinned: boolean; seenAt: string; /** Who may open it (the owner always can). */ visibility: ViewVisibility };

export type ViewError = { ok: false; code: "duplicate" | "limit" | "notfound"; error: string; existing?: SavedView };
export type ViewOk<T = object> = { ok: true } & T;

/** A row as the browser gets it. */
export const toView = (r: typeof savedViews.$inferSelect): SavedView => {
  const scope = r.scope as ViewScope;
  // Re-canonicalized on the way out: whatever is in the row, the page only ever sees valid keys for its scope.
  return { id: r.id, scope, name: r.name, params: canonicalParams(r.params ?? {}, scope), pinned: r.pinned, seenAt: r.seenAt.toISOString(), visibility: r.visibility as ViewVisibility };
};

const isUnique = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
};

export async function listViews(db: Db, userId: string, scope?: ViewScope): Promise<SavedView[]> {
  const rows = await db
    .select()
    .from(savedViews)
    .where(scope ? and(eq(savedViews.userId, userId), eq(savedViews.scope, scope)) : eq(savedViews.userId, userId))
    .orderBy(asc(savedViews.scope), asc(savedViews.position), asc(savedViews.createdAt));
  return rows.map(toView);
}

async function findByName(db: Db, userId: string, scope: ViewScope, name: string) {
  const [r] = await db
    .select()
    .from(savedViews)
    .where(and(eq(savedViews.userId, userId), eq(savedViews.scope, scope), sql`lower(${savedViews.name}) = lower(${name})`));
  return r;
}

const duplicate = (r: typeof savedViews.$inferSelect): ViewError => ({ ok: false, code: "duplicate", error: `You already have a smart list called “${r.name}”.`, existing: toView(r) });
const notFound: ViewError = { ok: false, code: "notfound", error: "That smart list no longer exists." };

/** Serialize writes of one user's one page (the 20-view limit and positions), across serverless instances. */
async function locked<T>(db: Db, userId: string, scope: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`saved_views:${userId}:${scope}`}))`);
    return fn(tx as unknown as Db);
  });
}

/** Save the page's filters under a name. With `replace`, a view with the same name (any case) is overwritten instead of refused. */
export async function createView(db: Db, userId: string, input: unknown, now = new Date()): Promise<ViewOk<{ view: SavedView }> | ViewError> {
  const { scope, name, params, replace } = saveViewInput.parse(input);
  const canon = canonicalParams(params, scope);
  try {
    return await locked(db, userId, scope, async (tx) => {
      const same = await findByName(tx, userId, scope, name);
      if (same) {
        if (!replace) return duplicate(same);
        // Replacing makes it a different list: what is new counts from now.
        const [r] = await tx.update(savedViews).set({ name, params: canon, updatedAt: now, seenAt: now }).where(and(eq(savedViews.id, same.id), eq(savedViews.userId, userId))).returning();
        return { ok: true as const, view: toView(r) };
      }
      const [{ n, top }] = await tx
        .select({ n: sql<number>`count(*)::int`, top: sql<number>`coalesce(max(${savedViews.position}), -1)::int` })
        .from(savedViews)
        .where(and(eq(savedViews.userId, userId), eq(savedViews.scope, scope)));
      if (n >= MAX_VIEWS_PER_SCOPE) return { ok: false as const, code: "limit" as const, error: `You can keep up to ${MAX_VIEWS_PER_SCOPE} smart lists per page. Delete one first.` };
      const [r] = await tx.insert(savedViews).values({ userId, scope, name, params: canon, position: top + 1, createdAt: now, updatedAt: now, seenAt: now }).returning();
      return { ok: true as const, view: toView(r) };
    });
  } catch (e) {
    if (!isUnique(e)) throw e;
    const same = await findByName(db, userId, scope, name);
    return same ? duplicate(same) : notFound;
  }
}

export async function renameView(db: Db, userId: string, input: unknown, now = new Date()): Promise<ViewOk<{ view: SavedView }> | ViewError> {
  const { id, name } = renameViewInput.parse(input);
  const [row] = await db.select().from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
  if (!row) return notFound;
  const same = await findByName(db, userId, row.scope as ViewScope, name);
  // Changing only the capitalization of its own name is fine.
  if (same && same.id !== row.id) return duplicate(same);
  try {
    const [r] = await db.update(savedViews).set({ name, updatedAt: now }).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId))).returning();
    return r ? { ok: true, view: toView(r) } : notFound;
  } catch (e) {
    if (!isUnique(e)) throw e;
    const other = await findByName(db, userId, row.scope as ViewScope, name);
    return other ? duplicate(other) : notFound;
  }
}

/** "Update to current filters": replaces the saved params (the scope's keys only). */
export async function updateViewParams(db: Db, userId: string, input: unknown, now = new Date()): Promise<ViewOk<{ view: SavedView }> | ViewError> {
  const { id, params } = updateViewInput.parse(input);
  const [row] = await db.select().from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
  if (!row) return notFound;
  let next = canonicalParams(params, row.scope as ViewScope);
  // "Hide ratings": the page the owner edited never showed (or applied) the list's score rules (the score minimums AND the review-count minimums that go with them), so saving the edit keeps them as they were.
  if (await loadHideRatings(db, userId)) {
    const old = row.params as Record<string, string>;
    next = { ...next, ...Object.fromEntries(SCORE_PARAM_KEYS.flatMap((k) => (old[k] !== undefined ? [[k, old[k]]] : []))) };
    // The sort is a visible control (the page showed the fallback, "Newest"): a client that names a sort (the edit bar always does for a spoiler-free owner, "newest" included) is saved as it says; only a call that names none keeps the old score sort.
    if (isScoreSort(old.sort) && params.sort === undefined) next.sort = old.sort;
  }
  const [r] = await db
    .update(savedViews)
    .set({ params: next, updatedAt: now })
    .where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)))
    .returning();
  return r ? { ok: true, view: toView(r) } : notFound;
}

export async function deleteView(db: Db, userId: string, input: unknown): Promise<ViewOk | ViewError> {
  const { id } = deleteViewInput.parse(input);
  // The invitees are read first: deleting the list takes its invites with it (cascade).
  const invitees = (await db.select({ id: savedViewInvites.userId }).from(savedViewInvites).innerJoin(savedViews, eq(savedViews.id, savedViewInvites.viewId)).where(and(eq(savedViewInvites.viewId, id), eq(savedViews.userId, userId)))).map((r) => r.id);
  const gone = await db.delete(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId))).returning({ id: savedViews.id });
  if (!gone.length) return notFound;
  // The invitations to it ("X shared a smart list with you") point at nothing now.
  await dropViewNotifications(db, id, invitees);
  return { ok: true };
}

/** Takes a smart list's `view_invited` notifications out of the invitees' bells. Only those people's rows are looked at (a list nobody was invited to touches nothing). */
export async function dropViewNotifications(db: Db, id: string, inviteeIds: string[]) {
  if (!inviteeIds.length) return;
  const { notifications } = schema;
  await db.delete(notifications).where(and(inArray(notifications.userId, inviteeIds), eq(notifications.type, "view_invited"), sql`${notifications.payload}->>'viewId' = ${id}`));
}

/** Move a view one step up or down within its page. Positions are renumbered 0..n-1 as part of the move. */
export async function moveView(db: Db, userId: string, input: unknown): Promise<ViewOk<{ views: SavedView[] }> | ViewError> {
  const { id, direction } = moveViewInput.parse(input);
  const [row] = await db.select({ scope: savedViews.scope }).from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
  if (!row) return notFound;
  return locked(db, userId, row.scope, async (tx) => {
    const rows = await tx
      .select({ id: savedViews.id })
      .from(savedViews)
      .where(and(eq(savedViews.userId, userId), eq(savedViews.scope, row.scope)))
      .orderBy(asc(savedViews.position), asc(savedViews.createdAt));
    const ids = rows.map((r) => r.id);
    const i = ids.indexOf(id);
    if (i < 0) return notFound;
    const j = direction === "up" ? i - 1 : i + 1;
    if (j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]];
    for (const [pos, vid] of ids.entries()) await tx.update(savedViews).set({ position: pos }).where(and(eq(savedViews.id, vid), eq(savedViews.userId, userId)));
    return { ok: true as const, views: await listViews(tx, userId, row.scope as ViewScope) };
  });
}

/** One of the owner's smart lists by id (a malformed, foreign or deleted id is just null: the same answer for all three). */
export async function getView(db: Db, userId: string, id: unknown): Promise<SavedView | null> {
  const ok = viewId.safeParse(id);
  if (!ok.success) return null;
  const [r] = await db.select().from(savedViews).where(and(eq(savedViews.id, ok.data), eq(savedViews.userId, userId)));
  return r ? toView(r) : null;
}

/** Pin a smart list to its page's filter bar (at most MAX_PINNED_PER_SCOPE per page) or unpin it. */
export async function setPinned(db: Db, userId: string, input: unknown, now = new Date()): Promise<ViewOk<{ view: SavedView }> | ViewError> {
  const { id, pinned } = pinViewInput.parse(input);
  const [row] = await db.select().from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
  if (!row) return notFound;
  return locked(db, userId, row.scope, async (tx) => {
    // The cap is checked under the lock on the row as it is now (not as it was read above): two pins of the same list, or a pin racing an
    // unpin, can't miscount. Pinning counts the OTHER pinned lists of the page, so a list that is already pinned is never refused.
    const [cur] = await tx.select({ pinned: savedViews.pinned }).from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
    if (!cur) return notFound;
    if (pinned) {
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(savedViews)
        .where(and(eq(savedViews.userId, userId), eq(savedViews.scope, row.scope), eq(savedViews.pinned, true), ne(savedViews.id, id)));
      if (n >= MAX_PINNED_PER_SCOPE) return { ok: false as const, code: "limit" as const, error: `You can pin up to ${MAX_PINNED_PER_SCOPE} smart lists per page. Unpin one first.` };
    }
    const [r] = await tx.update(savedViews).set({ pinned, updatedAt: now }).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId))).returning();
    return r ? { ok: true as const, view: toView(r) } : notFound;
  });
}

/** "I looked": what arrives after today counts as new next time. Only ever called by an explicit action, never by rendering a page. */
export async function markSeen(db: Db, userId: string, input: unknown, now = new Date()): Promise<ViewOk<{ view: SavedView }> | ViewError> {
  const { id } = seenViewInput.parse(input);
  const [r] = await db.update(savedViews).set({ seenAt: now }).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId))).returning();
  return r ? { ok: true, view: toView(r) } : notFound;
}
