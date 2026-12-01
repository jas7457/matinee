import type { CountryCode } from "./countries";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, isNotNull, notExists, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { movieFirstRelease } from "./title-country-sql";
import { isBlockedEitherWay } from "./friends";
import { canEditNote, canRemoveItem, listAccess, type ListAccess, type ListVisibility, type ViewerFacts } from "./list-access";
import { addItemsInput, collaboratorInput, createListInput, duplicateInput, inviteCandidatesInput, inviteInput, joinInput, LIST_LIMITS, moveItemInput, noteInput, removeItemInput, slug as slugSchema, slugInput, updateListInput } from "./list-validation";
import { isEnabled } from "./notification-prefs";
import { pushSoon } from "./push-after";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import { showAsMovie } from "./show-as-movie";
import { getShowsByIds, type ShowItem } from "./shows-query";
import { titleKey } from "./title-key";
import type { MediaType } from "./validation";
import { safeImage, type Relation } from "./social";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { lists, listItems, listCollaborators, listInvites, user, userSettings, friendships, userBlocks, notifications, movies, shows, userTitles } = schema;

/**
 * Lists. Every function takes the id of the signed-in user (`userId`, from the session, never from the request; null = signed out
 * where reading is allowed) and works out the viewer's rights itself with `listAccess` (src/lib/list-access.ts). Lists are addressed
 * by their public slug; user ids never leave this module (people are name / @handle / avatar). All input is validated with zod
 * (list-validation.ts), all SQL is parameterized, text is plain text. A list the viewer may not see is the same "not found" as a
 * list that doesn't exist.
 */

/** A message that is safe to show the user as is. */
export class ListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ListError";
  }
}
const NOT_FOUND = "That list doesn’t exist, or you can’t see it.";

/* ───────── ids ───────── */

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
/** 10 random base32 characters (50 bits): the public id in /l/<slug>. */
export function newSlug(): string {
  const b = randomBytes(10);
  return Array.from(b, (x) => B32[x & 31]).join("");
}
/** The share token: 144 random bits, URL-safe. */
export const newToken = () => randomBytes(18).toString("base64url");

export function tokenMatches(actual: string, given: string | null | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ───────── shared bits ───────── */

export type ListPerson = { handle: string | null; name: string; image: string | null };
export type ListSummary = {
  slug: string;
  name: string;
  description: string;
  ranked: boolean;
  visibility: ListVisibility;
  collaborative: boolean;
  coverMovieId: number | null;
  /** What the cover id is: a movie or a TV show on the list. */
  coverMediaType: MediaType;
  updatedAt: Date;
};
type ListRow = typeof lists.$inferSelect;

const summary = (r: ListRow): ListSummary => ({
  slug: r.slug,
  name: r.name,
  description: r.description,
  ranked: r.ranked,
  visibility: r.visibility,
  collaborative: r.collaborative,
  coverMovieId: r.coverMovieId,
  coverMediaType: r.coverMediaType,
  updatedAt: r.updatedAt,
});

async function findList(db: Db, slugRaw: unknown): Promise<ListRow | null> {
  const parsed = slugSchema.safeParse(slugRaw);
  if (!parsed.success) return null;
  const [r] = await db.select().from(lists).where(eq(lists.slug, parsed.data));
  return r ?? null;
}

export async function areFriends(db: Db, a: string, b: string): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`1` })
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), or(and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)), and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)))))
    .limit(1);
  return !!r;
}

/** Everything `listAccess` needs to know about the viewer (all from the database and the session, nothing from the client but the token). */
export async function viewerFacts(db: Db, userId: string | null, list: Pick<ListRow, "id" | "ownerId" | "shareToken">, token?: string | null): Promise<ViewerFacts> {
  const tokenOk = tokenMatches(list.shareToken, token);
  if (!userId || userId === list.ownerId) return { userId, isCollaborator: false, isFriend: false, isInvited: false, blocked: false, tokenOk };
  const [[c], [inv], isFriend, blocked] = await Promise.all([
    db.select({ n: sql<number>`1` }).from(listCollaborators).where(and(eq(listCollaborators.listId, list.id), eq(listCollaborators.userId, userId))).limit(1),
    db.select({ n: sql<number>`1` }).from(listInvites).where(and(eq(listInvites.listId, list.id), eq(listInvites.userId, userId))).limit(1),
    areFriends(db, userId, list.ownerId),
    isBlockedEitherWay(db, userId, list.ownerId),
  ]);
  return { userId, isCollaborator: !!c, isFriend, isInvited: !!inv, blocked, tokenOk };
}

async function access(db: Db, userId: string | null, list: ListRow, token?: string | null): Promise<ListAccess> {
  return listAccess(list, await viewerFacts(db, userId, list, token));
}

/** Serialize writes to one thing (a user's lists, one list's items), across serverless instances. */
async function locked<T>(db: Db, key: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    return fn(tx as unknown as Db);
  });
}

export async function personsByIds(db: Db, ids: string[]): Promise<Map<string, ListPerson>> {
  const out = new Map<string, ListPerson>();
  if (!ids.length) return out;
  const rows = await db
    .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(inArray(user.id, ids));
  for (const r of rows) out.set(r.id, { handle: r.handle, name: r.name, image: safeImage(r.image) });
  return out;
}

const SOMEONE: ListPerson = { handle: null, name: "Someone", image: null };

/* ───────── create / edit / delete ───────── */

export async function createList(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ slug: string }> {
  const input = createListInput.parse(raw);
  return locked(db, `lists:user:${userId}`, async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(lists).where(eq(lists.ownerId, userId));
    if (n >= LIST_LIMITS.listsPerUser) throw new ListError(`You can have up to ${LIST_LIMITS.listsPerUser} lists. Delete one first.`);
    for (let i = 0; i < 5; i++) {
      const [r] = await tx
        .insert(lists)
        .values({ slug: newSlug(), ownerId: userId, name: input.name, description: input.description, ranked: input.ranked, visibility: input.visibility, collaborative: input.collaborative, shareToken: newToken(), createdAt: now, updatedAt: now })
        .onConflictDoNothing({ target: lists.slug })
        .returning({ slug: lists.slug });
      if (r) return r;
    }
    throw new Error("Could not allocate a list id");
  });
}

/** Owner only. Omitted fields stay as they are. */
export async function updateList(db: Db, userId: string, raw: unknown, now = new Date()): Promise<ListSummary> {
  const input = updateListInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError(NOT_FOUND);
  const a = await access(db, userId, list);
  if (!a.canView) throw new ListError(NOT_FOUND);
  if (!a.canEditDetails) throw new ListError("Only the owner can change this list.");
  const coverType: MediaType = input.coverMediaType ?? "movie";
  if (input.coverMovieId) {
    const [on] = await db.select({ n: sql<number>`1` }).from(listItems).where(and(eq(listItems.listId, list.id), eq(listItems.mediaType, coverType), eq(listItems.tmdbId, input.coverMovieId)));
    if (!on) throw new ListError("The cover has to be a title on the list.");
  }
  const [r] = await db
    .update(lists)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.ranked !== undefined ? { ranked: input.ranked } : {}),
      ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      ...(input.collaborative !== undefined ? { collaborative: input.collaborative } : {}),
      ...(input.coverMovieId !== undefined ? { coverMovieId: input.coverMovieId, coverMediaType: input.coverMovieId === null ? "movie" : coverType } : {}),
      updatedAt: now,
    })
    .where(and(eq(lists.id, list.id), eq(lists.ownerId, userId)))
    .returning();
  // No longer Specific friends: the invitations ("X shared a list with you") go away (the invites themselves stay and apply again if it switches back).
  if (list.visibility === "invited" && r.visibility !== "invited") await dropListNotifications(db, list.slug, ["list_invited"]);
  return summary(r);
}

/** Owner only. "Not found" when nothing was deleted (not yours, or already gone), so the UI doesn't act as if it worked. */
export async function deleteList(db: Db, userId: string, raw: unknown): Promise<void> {
  const { slug } = slugInput.parse(raw);
  // Scoped to the owner in SQL too: nobody else's list can be deleted whatever happens above.
  const gone = await db.delete(lists).where(and(eq(lists.slug, slug), eq(lists.ownerId, userId))).returning({ id: lists.id });
  if (!gone.length) throw new ListError(NOT_FOUND);
  // Notifications about the list (joined / added / invited) point at nothing now.
  await dropListNotifications(db, slug, ["list_invited", "list_joined", "list_items_added"]);
}

async function dropListNotifications(db: Db, slug: string, types: schema.NotificationType[]) {
  await db.delete(notifications).where(and(inArray(notifications.type, types), sql`${notifications.payload}->>'slug' = ${slug}`));
}

/** Owner only: a new share token. Old links stop working for new viewers and joiners; existing collaborators stay. */
export async function regenerateToken(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ token: string }> {
  const { slug } = slugInput.parse(raw);
  const token = newToken();
  const [r] = await db.update(lists).set({ shareToken: token, updatedAt: now }).where(and(eq(lists.slug, slug), eq(lists.ownerId, userId))).returning({ id: lists.id });
  if (!r) throw new ListError(NOT_FOUND);
  return { token };
}

/* ───────── collaborators ───────── */

/** A signed-in person with the share link of a collaborative list becomes a collaborator. Idempotent. */
export async function joinList(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ slug: string; joined: boolean }> {
  const input = joinInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError("That link doesn’t work any more.");
  const facts = await viewerFacts(db, userId, list, input.token);
  const a = listAccess(list, facts);
  if (a.role === "owner" || a.role === "collaborator") return { slug: list.slug, joined: false };
  if (!a.canJoin) throw new ListError("That link doesn’t work any more. Ask for a new one.");
  const joined = await locked(db, `list:${list.id}`, async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(listCollaborators).where(eq(listCollaborators.listId, list.id));
    if (n >= LIST_LIMITS.collaborators) throw new ListError("This list already has as many collaborators as it can have.");
    const ins = await tx.insert(listCollaborators).values({ listId: list.id, userId, joinedAt: now }).onConflictDoNothing().returning({ u: listCollaborators.userId });
    return ins.length > 0;
  });
  if (joined) await notifyJoined(db, list.ownerId, list.slug, userId);
  return { slug: list.slug, joined };
}

/** Owner removes a collaborator by @handle. What they added stays (it just shows who added it). */
export async function removeCollaborator(db: Db, userId: string, raw: unknown): Promise<void> {
  const input = collaboratorInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list || list.ownerId !== userId) throw new ListError(NOT_FOUND);
  const [p] = await db.select({ id: userSettings.userId }).from(userSettings).where(eq(userSettings.handle, input.handle));
  if (!p) return;
  await db.delete(listCollaborators).where(and(eq(listCollaborators.listId, list.id), eq(listCollaborators.userId, p.id)));
}

/** A collaborator leaves the list; an invited friend takes themselves off it (the owner can invite them again). Never the owner: they delete. */
export async function leaveList(db: Db, userId: string, raw: unknown): Promise<void> {
  const { slug } = slugInput.parse(raw);
  const list = await findList(db, slug);
  if (!list || list.ownerId === userId) return;
  await db.delete(listCollaborators).where(and(eq(listCollaborators.listId, list.id), eq(listCollaborators.userId, userId)));
  await db.delete(listInvites).where(and(eq(listInvites.listId, list.id), eq(listInvites.userId, userId)));
}

/* ───────── invited friends ("Specific friends") ───────── */

/**
 * Owner only: invite friends (by @handle) to view the list. Only accepted friends, never someone blocked either way, never yourself;
 * anything else is skipped quietly (the same answer for "not a friend" and "doesn't exist"). Idempotent. Switches nothing else, and
 * refuses unless the list is already `invited` (invites only count for that visibility). Each new person gets one `list_invited` notification
 * (at most one per person and list per 24 hours, however often they are un-invited and invited again).
 */
export async function inviteFriends(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ invited: number }> {
  const input = inviteInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list || list.ownerId !== userId) throw new ListError(NOT_FOUND);
  if (list.visibility !== "invited") throw new ListError("Set “Who can see it” to Specific friends first, then invite people.");
  const wanted = await db.select({ id: userSettings.userId }).from(userSettings).where(inArray(userSettings.handle, input.handles));
  const ids = wanted.map((w) => w.id).filter((id) => id !== userId);
  if (!ids.length) return { invited: 0 };
  const fresh = await locked(db, `list:${list.id}`, async (tx) => {
    // Re-checked under the lock: the list may have been switched away from Specific friends, and a friendship may have ended or a block
    // been made, since the first look.
    const [cur] = await tx.select({ v: lists.visibility }).from(lists).where(and(eq(lists.id, list.id), eq(lists.ownerId, userId)));
    if (cur?.v !== "invited") throw new ListError("Set “Who can see it” to Specific friends first, then invite people.");
    const friendIds = (await Promise.all(ids.map(async (id) => ((await areFriends(tx, userId, id)) && !(await isBlockedEitherWay(tx, userId, id)) ? id : null)))).filter((x): x is string => !!x);
    const have = new Set((await tx.select({ id: listInvites.userId }).from(listInvites).where(eq(listInvites.listId, list.id))).map((r) => r.id));
    const add = friendIds.filter((id) => !have.has(id));
    if (have.size + add.length > LIST_LIMITS.invites) throw new ListError(`You can invite up to ${LIST_LIMITS.invites} friends to a list.`);
    if (add.length) await tx.insert(listInvites).values(add.map((id) => ({ listId: list.id, userId: id, invitedAt: now }))).onConflictDoNothing();
    return add;
  });
  for (const id of fresh) await notifyInvited(db, id, list.slug, userId, now);
  return { invited: fresh.length };
}

/** Owner only: take a friend off the list's invites. They lose access at once (their invitation drops out of the bell: it's hidden while the invite is gone). Idempotent. */
export async function uninviteFriend(db: Db, userId: string, raw: unknown): Promise<void> {
  const input = collaboratorInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list || list.ownerId !== userId) throw new ListError(NOT_FOUND);
  const [p] = await db.select({ id: userSettings.userId }).from(userSettings).where(eq(userSettings.handle, input.handle));
  if (!p) return;
  await db.delete(listInvites).where(and(eq(listInvites.listId, list.id), eq(listInvites.userId, p.id)));
}

export type InviteCandidate = ListPerson & { handle: string; invited: boolean };

/** Friends per page of the invite picker. */
export const INVITE_PAGE = 50;
export const likeEscape = (x: string) => x.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Owner only: my friends (not blocked) for the invite picker, with a flag for the ones already invited. Searched on the server (`q`: part of
 * the name or @handle) and paged (`offset`, `INVITE_PAGE` at a time, by name), so nobody is cut off however many friends there are.
 */
export async function inviteCandidates(db: Db, userId: string, raw: unknown): Promise<{ friends: InviteCandidate[]; hasMore: boolean }> {
  const { slug, q, offset } = inviteCandidatesInput.parse(raw);
  const list = await findList(db, slug);
  if (!list || list.ownerId !== userId) throw new ListError(NOT_FOUND);
  const has = q ? `%${likeEscape(q.replace(/^@/, ""))}%` : null;
  const rows = await db
    .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle, invited: sql<boolean>`exists (select 1 from list_invites li where li.list_id = ${list.id} and li.user_id = ${user.id})` })
    .from(friendships)
    .innerJoin(user, sql`${user.id} = case when ${friendships.requesterId} = ${userId} then ${friendships.addresseeId} else ${friendships.requesterId} end`)
    .innerJoin(userSettings, eq(userSettings.userId, user.id))
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)),
        isNotNull(userSettings.handle),
        notExists(blockedPair(db, userId, user.id)),
        has ? or(ilike(user.name, has), ilike(userSettings.handle, has)) : undefined,
      ),
    )
    .orderBy(asc(user.name), asc(userSettings.handle))
    .limit(INVITE_PAGE + 1)
    .offset(offset);
  return { friends: rows.slice(0, INVITE_PAGE).map((f) => ({ handle: f.handle!, name: f.name, image: safeImage(f.image), invited: !!f.invited })), hasMore: rows.length > INVITE_PAGE };
}

/* ───────── notifications ───────── */

async function notifyJoined(db: Db, ownerId: string, slug: string, actorId: string) {
  if (!(await isEnabled(db, ownerId, "list_joined"))) return; // the owner's global toggle
  const [same] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.userId, ownerId), eq(notifications.type, "list_joined"), sql`${notifications.payload}->>'slug' = ${slug}`, sql`${notifications.payload}->>'userId' = ${actorId}`))
    .limit(1);
  if (same) return; // leaving and joining again doesn't notify twice
  await db.insert(notifications).values({ userId: ownerId, type: "list_joined", mediaType: "movie", tmdbId: null, payload: { slug, userId: actorId } });
  await pushSoon(db, [ownerId]);
}

/** The same invitation isn't announced twice inside this window, however often the owner removes and re-invites the person. */
const INVITE_COOLDOWN_MS = 24 * 3_600_000;

/**
 * `list_invited` for a friend the owner just invited: one per person and list, and at most one per 24 hours. Revoking doesn't delete the
 * notification (`listNotifications` hides it while the invite is gone), so inviting again within a day just shows the same one again without
 * a new ping; after a day a fresh one replaces it.
 */
async function notifyInvited(db: Db, to: string, slug: string, ownerId: string, now: Date) {
  if (!(await isEnabled(db, to, "list_invited"))) return; // the invitee's global toggle
  const [same] = await db
    .select({ id: notifications.id, createdAt: notifications.createdAt })
    .from(notifications)
    .where(and(eq(notifications.userId, to), eq(notifications.type, "list_invited"), sql`${notifications.payload}->>'slug' = ${slug}`))
    .orderBy(desc(notifications.createdAt))
    .limit(1);
  if (same && now.getTime() - same.createdAt.getTime() < INVITE_COOLDOWN_MS) return;
  if (same) await db.delete(notifications).where(and(eq(notifications.userId, to), eq(notifications.type, "list_invited"), sql`${notifications.payload}->>'slug' = ${slug}`));
  await db.insert(notifications).values({ userId: to, type: "list_invited", mediaType: "movie", tmdbId: null, payload: { slug, userId: ownerId }, createdAt: now });
  await pushSoon(db, [to]);
}

/** "Someone added movies": at most one notification per list per hour (further adds inside the hour only raise its count). */
async function notifyAdded(db: Db, ownerId: string, slug: string, actorId: string, count: number, now: Date) {
  if (!(await isEnabled(db, ownerId, "list_items_added"))) return; // the owner's global toggle
  const since = new Date(now.getTime() - 3_600_000);
  const [recent] = await db
    .select({ id: notifications.id, payload: notifications.payload })
    .from(notifications)
    .where(and(eq(notifications.userId, ownerId), eq(notifications.type, "list_items_added"), sql`${notifications.payload}->>'slug' = ${slug}`, sql`${notifications.createdAt} > ${since}`))
    .orderBy(desc(notifications.createdAt))
    .limit(1);
  if (recent) {
    const p = recent.payload as schema.ListPayload;
    // More movies in the same hour: the count grows and the row is pending for push again (throttled: bundles push at most every few hours).
    await db.update(notifications).set({ payload: { ...p, count: (p.count ?? 0) + count }, pushPendingAt: now }).where(eq(notifications.id, recent.id));
    await pushSoon(db, [ownerId]);
    return;
  }
  await db.insert(notifications).values({ userId: ownerId, type: "list_items_added", mediaType: "movie", tmdbId: null, payload: { slug, userId: actorId, count }, createdAt: now });
  await pushSoon(db, [ownerId]);
}

/* ───────── items ───────── */

/** Make sure the title is in our `movies` / `shows` table (fetching it from TMDB within the on-demand budget): "ok", "missing" (TMDB doesn't know it) or "budget". */
export type EnsureMovie = (tmdbId: number, mediaType: MediaType) => Promise<"ok" | "missing" | "budget">;

export async function addItems(db: Db, userId: string, raw: unknown, ensure: EnsureMovie, now = new Date()): Promise<{ added: number; total: number }> {
  const input = addItemsInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError(NOT_FOUND);
  const a = await access(db, userId, list, input.token);
  if (!a.canView) throw new ListError(NOT_FOUND);
  if (!a.canAdd) throw new ListError(a.canJoin ? "Join the list to add movies." : "You can’t add movies to this list.");
  const mt = input.mediaType;
  const noun = mt === "tv" ? "show" : "movie";
  // Unknown / over-budget titles are refused before anything is written.
  for (const id of input.tmdbIds) {
    const got = await ensure(id, mt);
    if (got === "missing") throw new ListError(`We couldn’t find that ${noun}.`);
    if (got === "budget") throw new ListError(`We’ve looked up a lot of new ${noun}s today. Try again tomorrow.`);
  }
  const rows = mt === "tv" ? await db.select({ id: shows.tmdbId, adult: shows.adult }).from(shows).where(inArray(shows.tmdbId, input.tmdbIds)) : await db.select({ id: movies.tmdbId, adult: movies.adult }).from(movies).where(inArray(movies.tmdbId, input.tmdbIds));
  const known = new Set(rows.filter((m) => !m.adult).map((m) => m.id));
  if (input.tmdbIds.some((id) => !known.has(id))) throw new ListError(`We couldn’t find that ${noun}.`);
  const result = await locked(db, `list:${list.id}`, async (tx) => {
    const [{ n, top }] = await tx
      .select({ n: sql<number>`count(*)::int`, top: sql<number>`coalesce(max(${listItems.position}), -1)::int` })
      .from(listItems)
      .where(eq(listItems.listId, list.id));
    const existing = new Set((await tx.select({ id: listItems.tmdbId }).from(listItems).where(and(eq(listItems.listId, list.id), eq(listItems.mediaType, mt), inArray(listItems.tmdbId, input.tmdbIds)))).map((r) => r.id));
    const fresh = input.tmdbIds.filter((id) => !existing.has(id));
    if (n + fresh.length > LIST_LIMITS.itemsPerList) throw new ListError(`A list can hold up to ${LIST_LIMITS.itemsPerList} movies.`);
    if (fresh.length) {
      await tx
        .insert(listItems)
        .values(fresh.map((id, i) => ({ listId: list.id, mediaType: mt, tmdbId: id, position: top + 1 + i, note: input.note && fresh.length === 1 ? input.note : null, addedBy: userId, addedAt: now })))
        .onConflictDoNothing();
      await tx.update(lists).set({ updatedAt: now }).where(eq(lists.id, list.id));
    }
    return { added: fresh.length, total: n + fresh.length };
  });
  if (result.added > 0 && userId !== list.ownerId) await notifyAdded(db, list.ownerId, list.slug, userId, result.added, now);
  return result;
}

async function loadItem(db: Db, listId: string, mediaType: MediaType, tmdbId: number) {
  const [r] = await db.select().from(listItems).where(and(eq(listItems.listId, listId), eq(listItems.mediaType, mediaType), eq(listItems.tmdbId, tmdbId)));
  return r ?? null;
}

/** The owner removes any item; a collaborator only the ones they added. Idempotent. */
export async function removeItem(db: Db, userId: string, raw: unknown, now = new Date()): Promise<void> {
  const input = removeItemInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError(NOT_FOUND);
  const a = await access(db, userId, list);
  if (!a.canView) throw new ListError(NOT_FOUND);
  const item = await loadItem(db, list.id, input.mediaType, input.tmdbId);
  if (!item) return;
  if (!canRemoveItem(a, userId, item.addedBy)) throw new ListError("You can only remove movies you added.");
  await db.delete(listItems).where(and(eq(listItems.listId, list.id), eq(listItems.mediaType, input.mediaType), eq(listItems.tmdbId, input.tmdbId)));
  await db.update(lists).set({ updatedAt: now, ...(list.coverMediaType === input.mediaType && list.coverMovieId === input.tmdbId ? { coverMovieId: null, coverMediaType: "movie" as const } : {}) }).where(eq(lists.id, list.id));
}

/** Edit the note of an item: whoever added it, or the owner. Empty text clears it. */
export async function setNote(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ note: string | null }> {
  const input = noteInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError(NOT_FOUND);
  const a = await access(db, userId, list);
  if (!a.canView) throw new ListError(NOT_FOUND);
  const item = await loadItem(db, list.id, input.mediaType, input.tmdbId);
  if (!item) throw new ListError("That movie isn’t on the list any more.");
  if (!canEditNote(a, userId, item.addedBy)) throw new ListError("You can only edit notes on movies you added.");
  const note = input.note === "" ? null : input.note;
  await db.update(listItems).set({ note }).where(and(eq(listItems.listId, list.id), eq(listItems.mediaType, input.mediaType), eq(listItems.tmdbId, input.tmdbId)));
  await db.update(lists).set({ updatedAt: now }).where(eq(lists.id, list.id));
  return { note };
}

/** The list's items in order: position, then date added. */
const ORDER = [asc(listItems.position), asc(listItems.addedAt), asc(listItems.mediaType), asc(listItems.tmdbId)];

/** Owner only: move one movie to position `to` (0-based; clamped), renumbering the whole list 0..n-1. */
export async function moveItem(db: Db, userId: string, raw: unknown, now = new Date()): Promise<void> {
  const input = moveItemInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError(NOT_FOUND);
  const a = await access(db, userId, list);
  if (!a.canView) throw new ListError(NOT_FOUND);
  if (!a.canReorder) throw new ListError("Only the owner can reorder the list.");
  await locked(db, `list:${list.id}`, async (tx) => {
    const ids = (await tx.select({ id: listItems.tmdbId, mt: listItems.mediaType }).from(listItems).where(eq(listItems.listId, list.id)).orderBy(...ORDER)).map((r) => ({ id: r.id, mt: r.mt }));
    const from = ids.findIndex((x) => x.id === input.tmdbId && x.mt === input.mediaType);
    if (from < 0) throw new ListError("That title isn’t on the list any more.");
    const [moved] = ids.splice(from, 1);
    ids.splice(Math.min(input.to, ids.length), 0, moved);
    const values = sql.join(ids.map((x, i) => sql`(${x.mt}::text, ${x.id}::int, ${i}::int)`), sql`, `);
    await tx.execute(sql`update list_items set position = v.p from (values ${values}) as v(mt, id, p) where list_items.list_id = ${list.id} and list_items.media_type = v.mt and list_items.tmdb_id = v.id`);
    await tx.update(lists).set({ updatedAt: now }).where(eq(lists.id, list.id));
  });
}

/** Copy a list you may view into a new PRIVATE list of your own (items in order, with notes). */
export async function duplicateList(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ slug: string }> {
  const input = duplicateInput.parse(raw);
  const list = await findList(db, input.slug);
  if (!list) throw new ListError(NOT_FOUND);
  const a = await access(db, userId, list, input.token);
  if (!a.canView) throw new ListError(NOT_FOUND);
  if (!a.canDuplicate) throw new ListError("Sign in to copy this list.");
  const items = await db.select().from(listItems).where(eq(listItems.listId, list.id)).orderBy(...ORDER);
  return locked(db, `lists:user:${userId}`, async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(lists).where(eq(lists.ownerId, userId));
    if (n >= LIST_LIMITS.listsPerUser) throw new ListError(`You can have up to ${LIST_LIMITS.listsPerUser} lists. Delete one first.`);
    const name = `Copy of ${list.name}`.slice(0, LIST_LIMITS.name).trim();
    for (let i = 0; i < 5; i++) {
      const [r] = await tx
        .insert(lists)
        .values({ slug: newSlug(), ownerId: userId, name, description: list.description, ranked: list.ranked, visibility: "private", collaborative: false, shareToken: newToken(), createdAt: now, updatedAt: now })
        .onConflictDoNothing({ target: lists.slug })
        .returning({ id: lists.id, slug: lists.slug });
      if (!r) continue;
      if (items.length) {
        await tx.insert(listItems).values(items.map((it, k) => ({ listId: r.id, mediaType: it.mediaType, tmdbId: it.tmdbId, position: k, note: it.note, addedBy: userId, addedAt: now })));
      }
      return { slug: r.slug };
    }
    throw new Error("Could not allocate a list id");
  });
}

/* ───────── reading one list ───────── */

export type ListView = {
  list: ListSummary;
  access: ListAccess;
  owner: ListPerson;
  /** Collaborators the viewer may see: nobody the viewer (or the owner) has blocked, or been blocked by. */
  collaborators: ListPerson[];
  /** The friends invited to view (owner only; empty for everyone else, who never learn who else was invited). */
  invited: ListPerson[];
  /** Only for people who may share it (owner, collaborators of an open list). */
  shareToken: string | null;
  itemCount: number;
  /** Holds a valid link: the page keeps it on its own URLs. */
  tokenOk: boolean;
};

/** Everyone who has blocked, or been blocked by, any of these users (ids from the server). */
async function blockedWith(db: Db, ids: (string | null)[]): Promise<Set<string>> {
  const who = [...new Set(ids.filter((x): x is string => !!x))];
  if (!who.length) return new Set();
  const rows = await db.select({ a: userBlocks.blockerId, b: userBlocks.blockedId }).from(userBlocks).where(or(inArray(userBlocks.blockerId, who), inArray(userBlocks.blockedId, who)));
  const out = new Set<string>();
  for (const r of rows) {
    if (who.includes(r.a)) out.add(r.b);
    if (who.includes(r.b)) out.add(r.a);
  }
  return out;
}

/** The list as the viewer may see it, or null (missing, or not allowed: the page is a 404). `token` is the `k` from the URL. */
export async function getListView(db: Db, userId: string | null, slugRaw: unknown, token?: string | null): Promise<ListView | null> {
  const list = await findList(db, slugRaw);
  if (!list) return null;
  const facts = await viewerFacts(db, userId, list, token);
  const a = listAccess(list, facts);
  if (!a.canView) return null;
  const [[c], collabRows, inviteRows, blockedIds] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(listItems).where(eq(listItems.listId, list.id)),
    db.select({ id: listCollaborators.userId }).from(listCollaborators).where(eq(listCollaborators.listId, list.id)).orderBy(asc(listCollaborators.joinedAt)),
    a.role === "owner" ? db.select({ id: listInvites.userId }).from(listInvites).where(eq(listInvites.listId, list.id)).orderBy(asc(listInvites.invitedAt)) : Promise.resolve([]),
    blockedWith(db, [userId, list.ownerId]),
  ]);
  const shownCollab = collabRows.filter((r) => !blockedIds.has(r.id));
  const people = await personsByIds(db, [list.ownerId, ...shownCollab.map((r) => r.id), ...inviteRows.map((r) => r.id)]);
  return {
    list: summary(list),
    access: a,
    owner: people.get(list.ownerId) ?? SOMEONE,
    collaborators: shownCollab.flatMap((r) => (people.has(r.id) ? [people.get(r.id)!] : [])),
    invited: inviteRows.flatMap((r) => (people.has(r.id) ? [people.get(r.id)!] : [])),
    shareToken: a.canShareToken ? list.shareToken : null,
    itemCount: c?.n ?? 0,
    tokenOk: facts.tokenOk,
  };
}

export type ListItemRow = {
  tmdbId: number;
  mediaType: MediaType;
  /** The browser's key for it (see title-key.ts): the id, or minus the id of a TV show. */
  key: number;
  position: number;
  note: string | null;
  addedAt: Date;
  addedBy: ListPerson | null;
  /** I added it (collaborators may remove / annotate their own). */
  mine: boolean;
  firstReleaseDate: string | null;
  sortTitle: string;
};

/** The list's items in list order, with who added each and whether the viewer added it. Caller has checked the viewer may view. */
export async function getListItems(db: Db, slugRaw: unknown, viewerId: string | null): Promise<ListItemRow[]> {
  const list = await findList(db, slugRaw);
  if (!list) return [];
  const rows = await db
    .select({
      tmdbId: listItems.tmdbId,
      mediaType: listItems.mediaType,
      position: listItems.position,
      note: listItems.note,
      addedAt: listItems.addedAt,
      addedBy: listItems.addedBy,
      first: movieFirstRelease,
      sortTitle: movies.sortTitle,
      showFirst: shows.firstAirDate,
      showSort: shows.sortName,
    })
    .from(listItems)
    .leftJoin(movies, and(eq(listItems.mediaType, "movie"), eq(movies.tmdbId, listItems.tmdbId)))
    .leftJoin(shows, and(eq(listItems.mediaType, "tv"), eq(shows.tmdbId, listItems.tmdbId)))
    .where(eq(listItems.listId, list.id))
    .orderBy(...ORDER);
  // "Added by" never names someone the viewer (or the owner) blocked, or who blocked them: the same people the avatars leave out.
  const [people, blockedIds] = await Promise.all([personsByIds(db, [...new Set(rows.flatMap((r) => (r.addedBy ? [r.addedBy] : [])))]), blockedWith(db, [viewerId, list.ownerId])]);
  return rows.map((r) => ({
    tmdbId: r.tmdbId,
    mediaType: r.mediaType,
    key: titleKey(r.mediaType, r.tmdbId),
    position: r.position,
    note: r.note,
    addedAt: r.addedAt,
    addedBy: r.addedBy ? (blockedIds.has(r.addedBy) ? SOMEONE : (people.get(r.addedBy) ?? null)) : null,
    mine: !!viewerId && r.addedBy === viewerId,
    firstReleaseDate: (r.mediaType === "tv" ? r.showFirst : r.first) ?? null,
    sortTitle: (r.mediaType === "tv" ? r.showSort : r.sortTitle) ?? "",
  }));
}

/** An item with its card data: `movie` is always set (a show in movie shape, for sorting / filtering); `show` is the real item of a TV show. */
export type ListEntry = ListItemRow & { movie: MovieItem; show?: ShowItem };

/** Items joined with their movies / shows (card data). Items whose row is gone are skipped. */
export async function getListEntries(db: Db, slugRaw: unknown, viewerId: string | null, t: Thresholds, country: CountryCode): Promise<ListEntry[]> {
  const rows = await getListItems(db, slugRaw, viewerId);
  const ids = (mt: MediaType) => rows.filter((r) => r.mediaType === mt).map((r) => r.tmdbId);
  const [ms, ss] = await Promise.all([
    getMoviesByIds(db as never, ids("movie"), t, { country, includeUnlisted: true }),
    ids("tv").length ? getShowsByIds(db as never, ids("tv"), t, { country, includeUnlisted: true }) : Promise.resolve([]),
  ]);
  const movieItems = new Map(ms.map((m) => [m.tmdbId, m]));
  const showItems = new Map(ss.map((m) => [m.tmdbId, m]));
  return rows.flatMap((r): ListEntry[] => {
    if (r.mediaType === "tv") {
      const show = showItems.get(r.tmdbId);
      return show ? [{ ...r, movie: showAsMovie(show), show }] : [];
    }
    const movie = movieItems.get(r.tmdbId);
    return movie ? [{ ...r, movie }] : [];
  });
}

/** Which of these titles the viewer has marked Watched, as title keys (for "Watched 4 of 12" and the watched filter). */
export async function watchedAmong(db: Db, userId: string, items: { tmdbId: number; mediaType?: MediaType }[] | number[]): Promise<Set<number>> {
  const list = (items as (number | { tmdbId: number; mediaType?: MediaType })[]).map((i) => (typeof i === "number" ? { tmdbId: i, mediaType: "movie" as MediaType } : { tmdbId: i.tmdbId, mediaType: i.mediaType ?? "movie" }));
  if (!list.length) return new Set();
  const out = new Set<number>();
  for (const mt of ["movie", "tv"] as const) {
    const ids = list.filter((i) => i.mediaType === mt).map((i) => i.tmdbId);
    if (!ids.length) continue;
    const rows = await db
      .select({ id: userTitles.tmdbId })
      .from(userTitles)
      .where(and(eq(userTitles.userId, userId), eq(userTitles.mediaType, mt), eq(userTitles.status, "watched"), inArray(userTitles.tmdbId, ids)));
    for (const r of rows) out.add(titleKey(mt, r.id));
  }
  return out;
}

/** Posters of the first 4 items in list order, for the collage (list page header, OG image). */
export async function collagePosters(db: Db, slugRaw: unknown): Promise<(string | null)[]> {
  const list = await findList(db, slugRaw);
  if (!list) return [];
  const rows = await db
    .select({ p: movies.posterPath, sp: shows.posterPath })
    .from(listItems)
    .leftJoin(movies, and(eq(listItems.mediaType, "movie"), eq(movies.tmdbId, listItems.tmdbId)))
    .leftJoin(shows, and(eq(listItems.mediaType, "tv"), eq(shows.tmdbId, listItems.tmdbId)))
    .where(eq(listItems.listId, list.id))
    .orderBy(...ORDER)
    .limit(4);
  return rows.map((r) => r.p ?? r.sp);
}

/* ───────── listings ───────── */

export type ListCard = ListSummary & {
  itemCount: number;
  /** First posters (up to 4) for the collage. */
  posters: (string | null)[];
  /** Backdrop of the chosen cover movie (replaces the collage). */
  coverBackdrop: string | null;
  owner: ListPerson;
  role: "owner" | "collaborator" | "viewer";
};

/** The first four posters of each list (list order) and counts, for cards. */
async function decorate(db: Db, rows: ListRow[], roleOf: (r: ListRow) => ListCard["role"]): Promise<ListCard[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ranked = db
    .select({ listId: listItems.listId, tmdbId: listItems.tmdbId, mediaType: listItems.mediaType, rn: sql<number>`row_number() over (partition by ${listItems.listId} order by ${listItems.position}, ${listItems.addedAt}, ${listItems.tmdbId})`.as("rn") })
    .from(listItems)
    .where(inArray(listItems.listId, ids))
    .as("ranked");
  const coverIds = (mt: MediaType) => [...new Set(rows.flatMap((r) => (r.coverMovieId && r.coverMediaType === mt ? [r.coverMovieId] : [])))];
  const [first, counts, owners, covers, showCovers] = await Promise.all([
    db
      .select({ listId: ranked.listId, posterPath: movies.posterPath, showPoster: shows.posterPath, rn: ranked.rn })
      .from(ranked)
      .leftJoin(movies, and(eq(ranked.mediaType, "movie"), eq(movies.tmdbId, ranked.tmdbId)))
      .leftJoin(shows, and(eq(ranked.mediaType, "tv"), eq(shows.tmdbId, ranked.tmdbId)))
      .where(sql`${ranked.rn} <= 4`)
      .orderBy(asc(ranked.rn)),
    db.select({ listId: listItems.listId, n: sql<number>`count(*)::int` }).from(listItems).where(inArray(listItems.listId, ids)).groupBy(listItems.listId),
    personsByIds(db, [...new Set(rows.map((r) => r.ownerId))]),
    coverIds("movie").length ? db.select({ id: movies.tmdbId, backdrop: movies.backdropPath }).from(movies).where(inArray(movies.tmdbId, coverIds("movie"))) : Promise.resolve([]),
    coverIds("tv").length ? db.select({ id: shows.tmdbId, backdrop: shows.backdropPath }).from(shows).where(inArray(shows.tmdbId, coverIds("tv"))) : Promise.resolve([]),
  ]);
  const posters = new Map<string, (string | null)[]>();
  for (const f of first) posters.set(f.listId, [...(posters.get(f.listId) ?? []), f.posterPath ?? f.showPoster]);
  const n = new Map(counts.map((c) => [c.listId, c.n]));
  const backdrop = new Map([...covers.map((c) => [titleKey("movie", c.id), c.backdrop] as const), ...showCovers.map((c) => [titleKey("tv", c.id), c.backdrop] as const)]);
  return rows.map((r) => ({
    ...summary(r),
    itemCount: n.get(r.id) ?? 0,
    posters: posters.get(r.id) ?? [],
    coverBackdrop: r.coverMovieId ? (backdrop.get(titleKey(r.coverMediaType, r.coverMovieId)) ?? null) : null,
    owner: owners.get(r.ownerId) ?? SOMEONE,
    role: roleOf(r),
  }));
}

export function blockedPair(db: Db, a: string, b: typeof lists.ownerId | typeof user.id) {
  return db
    .select({ x: sql`1` })
    .from(userBlocks)
    .where(or(and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)), and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a))));
}

/** Lists a friend invited me to view ("Specific friends"): the list is `invited`, I have the invite, we're still friends, nobody blocked anybody. */
function invitedTo(db: Db, userId: string) {
  return db
    .select({ l: lists })
    .from(listInvites)
    .innerJoin(lists, eq(lists.id, listInvites.listId))
    .where(
      and(
        eq(listInvites.userId, userId),
        eq(lists.visibility, "invited"),
        notExists(blockedPair(db, userId, lists.ownerId)),
        sql`exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${userId} and f.addressee_id = ${lists.ownerId}) or (f.addressee_id = ${userId} and f.requester_id = ${lists.ownerId})))`,
      ),
    )
    .orderBy(desc(lists.updatedAt));
}

/**
 * My lists: the ones I own, the ones I collaborate on and the ones friends invited me to view (role "viewer"), never where I'm blocked
 * either way with the owner. Newest activity first within each kind.
 */
export async function myLists(db: Db, userId: string): Promise<ListCard[]> {
  const [owned, joined, invited] = await Promise.all([
    db.select().from(lists).where(eq(lists.ownerId, userId)).orderBy(desc(lists.updatedAt)),
    db
      .select({ l: lists })
      .from(listCollaborators)
      .innerJoin(lists, eq(lists.id, listCollaborators.listId))
      .where(and(eq(listCollaborators.userId, userId), notExists(blockedPair(db, userId, lists.ownerId))))
      .orderBy(desc(lists.updatedAt)),
    invitedTo(db, userId),
  ]);
  const collab = new Set(joined.map((j) => j.l.id));
  const extra = invited.map((j) => j.l).filter((l) => !collab.has(l.id));
  return decorate(db, [...owned, ...joined.map((j) => j.l), ...extra], (r) => (r.ownerId === userId ? "owner" : collab.has(r.id) ? "collaborator" : "viewer"));
}

/** Visibilities of someone's lists that a viewer with this relation sees in a listing (their profile). Never link or private for others. */
export function listedVisibilities(rel: Relation): ListVisibility[] {
  return rel === "self" ? ["private", "invited", "link", "friends", "public"] : rel === "friend" ? ["friends", "public"] : ["public"];
}

/** The lists on someone's profile for this viewer (the caller has already refused blocked pairs). Not their collaborations. */
export async function profileLists(db: Db, ownerId: string, rel: Relation): Promise<ListCard[]> {
  const rows = await db
    .select()
    .from(lists)
    .where(and(eq(lists.ownerId, ownerId), inArray(lists.visibility, listedVisibilities(rel))))
    .orderBy(desc(lists.updatedAt))
    .limit(100);
  return decorate(db, rows, () => (rel === "self" ? "owner" : "viewer"));
}

export async function profileListCount(db: Db, ownerId: string, rel: Relation): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(lists).where(and(eq(lists.ownerId, ownerId), inArray(lists.visibility, listedVisibilities(rel))));
  return r?.n ?? 0;
}

export type ListWithMovie = { slug: string; name: string; itemCount: number; owner: ListPerson; role: ListCard["role"]; visibility: ListVisibility };

/**
 * "Lists with this movie": lists that contain it and that this viewer would see in a listing: their own, ones they collaborate on,
 * friends' friends-visible lists and public lists (never private or link lists of others). Signed-out viewers: public lists only.
 */
export async function listsWithMovie(db: Db, userId: string | null, tmdbId: number, limit = 8, mediaType: MediaType = "movie"): Promise<ListWithMovie[]> {
  const visible = userId
    ? or(
        eq(lists.ownerId, userId),
        and(
          notExists(blockedPair(db, userId, lists.ownerId)),
          or(
            eq(lists.visibility, "public"),
            sql`exists (select 1 from list_collaborators lc where lc.list_id = ${lists.id} and lc.user_id = ${userId})`,
            and(
              eq(lists.visibility, "invited"),
              sql`exists (select 1 from list_invites li where li.list_id = ${lists.id} and li.user_id = ${userId})`,
              sql`exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${userId} and f.addressee_id = ${lists.ownerId}) or (f.addressee_id = ${userId} and f.requester_id = ${lists.ownerId})))`,
            ),
            and(
              eq(lists.visibility, "friends"),
              sql`exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${userId} and f.addressee_id = ${lists.ownerId}) or (f.addressee_id = ${userId} and f.requester_id = ${lists.ownerId})))`,
            ),
          ),
        ),
      )
    : eq(lists.visibility, "public");
  const rows = await db
    .select({ l: lists })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(listItems.mediaType, mediaType), eq(listItems.tmdbId, tmdbId), visible))
    .orderBy(desc(lists.updatedAt))
    .limit(Math.min(Math.max(1, limit), 24));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.l.id);
  const [counts, owners, mine] = await Promise.all([
    db.select({ listId: listItems.listId, n: sql<number>`count(*)::int` }).from(listItems).where(inArray(listItems.listId, ids)).groupBy(listItems.listId),
    personsByIds(db, [...new Set(rows.map((r) => r.l.ownerId))]),
    userId ? db.select({ id: listCollaborators.listId }).from(listCollaborators).where(and(eq(listCollaborators.userId, userId), inArray(listCollaborators.listId, ids))) : Promise.resolve([]),
  ]);
  const n = new Map(counts.map((c) => [c.listId, c.n]));
  const collab = new Set(mine.map((m) => m.id));
  return rows.map(({ l }) => ({
    slug: l.slug,
    name: l.name,
    itemCount: n.get(l.id) ?? 0,
    owner: owners.get(l.ownerId) ?? SOMEONE,
    role: userId && l.ownerId === userId ? "owner" : collab.has(l.id) ? "collaborator" : "viewer",
    visibility: l.visibility,
  }));
}

export type PickerList = { slug: string; name: string; visibility: ListVisibility; itemCount: number; role: "owner" | "collaborator"; has: boolean };

/** The "Add to list" picker: my lists and the ones I collaborate on, with a flag for the ones that already hold this movie. */
export async function pickerLists(db: Db, userId: string, tmdbId: number, mediaType: MediaType = "movie"): Promise<PickerList[]> {
  // Only lists I can add to (not the ones I merely may view).
  const mine = (await myLists(db, userId)).filter((l) => l.role !== "viewer");
  if (!mine.length) return [];
  const rows = await db
    .select({ slug: lists.slug })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(listItems.mediaType, mediaType), eq(listItems.tmdbId, tmdbId), inArray(lists.slug, mine.map((m) => m.slug))));
  const has = new Set(rows.map((r) => r.slug));
  return mine.map((m) => ({ slug: m.slug, name: m.name, visibility: m.visibility, itemCount: m.itemCount, role: m.role === "owner" ? "owner" : "collaborator", has: has.has(m.slug) }));
}
