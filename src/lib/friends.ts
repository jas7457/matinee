import { and, asc, eq, ilike, inArray, isNotNull, ne, notExists, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { dropAuthorFromBundles } from "./friend-review-bundles";
import { isEnabled } from "./notification-prefs";
import { pushSoon } from "./push-after";
import { safeImage, type Relation } from "./social";
import { handleRef, peopleQuery } from "./validation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { friendships: fs, user, userSettings, userBlocks, userMutes, notifications } = schema;

/**
 * Friend requests, friendships and blocks. Every function takes the id of the signed-in user (`me`, from the session) and
 * people are addressed by @handle (never by internal id, never by email). Whoever has blocked you, or been blocked by you,
 * does not exist as far as these functions are concerned. All input is validated with zod; all SQL is parameterized.
 */

/** A message that is safe to show the user as is. */
export class SocialError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SocialError";
  }
}
const NOT_FOUND = "We couldn’t find that person.";

export type Person = { handle: string; name: string; image: string | null };
/** How `me` is connected to someone: friends, I asked them, they asked me, or nothing. (A declined request still looks "outgoing" to the sender.) */
export type RelState = "self" | "friends" | "outgoing" | "incoming" | "none";

type Found = Person & { id: string };

async function findByHandle(db: Db, handleRaw: unknown): Promise<Found | null> {
  const parsed = handleRef.safeParse(handleRaw);
  if (!parsed.success) return null;
  const [r] = await db
    .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle })
    .from(userSettings)
    .innerJoin(user, eq(user.id, userSettings.userId))
    .where(eq(userSettings.handle, parsed.data));
  return r && r.handle ? { id: r.id, name: r.name, image: safeImage(r.image), handle: r.handle } : null;
}

export async function isBlockedEitherWay(db: Db, a: string, b: string): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`1` })
    .from(userBlocks)
    .where(or(and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)), and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a))))
    .limit(1);
  return !!r;
}

/** The person with this handle, as seen by `me`: null if there's no such person, or either of you blocked the other. */
export async function findVisiblePerson(db: Db, me: string, handleRaw: unknown): Promise<Found | null> {
  const p = await findByHandle(db, handleRaw);
  if (!p) return null;
  if (p.id !== me && (await isBlockedEitherWay(db, me, p.id))) return null;
  return p;
}

const pair = (a: string, b: string) => or(and(eq(fs.requesterId, a), eq(fs.addresseeId, b)), and(eq(fs.requesterId, b), eq(fs.addresseeId, a)));

async function pairRow(db: Db, a: string, b: string) {
  const [r] = await db.select().from(fs).where(pair(a, b));
  return r;
}

function stateOf(me: string, row: { requesterId: string; status: schema.FriendshipStatus } | undefined): RelState {
  if (!row) return "none";
  if (row.status === "accepted") return "friends";
  if (row.requesterId === me) return "outgoing"; // pending, or declined (the sender isn't told)
  return row.status === "pending" ? "incoming" : "none"; // I declined them
}

export async function relationState(db: Db, me: string, otherId: string): Promise<RelState> {
  if (me === otherId) return "self";
  return stateOf(me, await pairRow(db, me, otherId));
}

/** How `me` is connected to each of these people (ids from the server, never from the client). People not in the map are "none". */
export async function relationStates(db: Db, me: string, ids: string[]): Promise<Map<string, RelState>> {
  const out = new Map<string, RelState>();
  if (ids.length === 0) return out;
  const rows = await db
    .select()
    .from(fs)
    .where(or(and(eq(fs.requesterId, me), inArray(fs.addresseeId, ids)), and(eq(fs.addresseeId, me), inArray(fs.requesterId, ids))));
  for (const r of rows) out.set(r.requesterId === me ? r.addresseeId : r.requesterId, stateOf(me, r));
  for (const id of ids) if (!out.has(id)) out.set(id, id === me ? "self" : "none");
  return out;
}

/** "friend" only for an accepted friendship. */
export const toRelation = (s: RelState): Relation => (s === "self" ? "self" : s === "friends" ? "friend" : "none");

/* ───────── notifications ───────── */

async function notifyFriend(db: Db, to: string, type: "friend_request" | "friend_accepted", from: { id: string; name: string; image: string | null }) {
  if (!(await isEnabled(db, to, type))) return; // the recipient's global toggle
  await db.insert(notifications).values({ userId: to, type, mediaType: "movie", tmdbId: null, payload: { userId: from.id, name: from.name, image: safeImage(from.image) } });
  await pushSoon(db, [to]);
}

/** Remove / read the friend notifications `userId` got from `fromId`. */
async function clearNotifications(db: Db, userId: string, fromId: string, types: schema.NotificationType[], mode: "delete" | "read") {
  const where = and(eq(notifications.userId, userId), inArray(notifications.type, types), sql`${notifications.payload}->>'userId' = ${fromId}`);
  if (mode === "delete") await db.delete(notifications).where(where);
  else await db.update(notifications).set({ readAt: new Date() }).where(and(where, sql`${notifications.readAt} is null`));
}

/** Lists a friend was invited to ("Specific friends") stop being shared when the friendship ends or someone is blocked, both ways round (they don't come back if you become friends again). */
async function dropListInvitesBetween(db: Db, a: string, b: string) {
  const { lists, listInvites } = schema;
  const rows = await db
    .select({ listId: lists.id, slug: lists.slug, userId: listInvites.userId })
    .from(listInvites)
    .innerJoin(lists, eq(lists.id, listInvites.listId))
    .where(or(and(eq(lists.ownerId, a), eq(listInvites.userId, b)), and(eq(lists.ownerId, b), eq(listInvites.userId, a))));
  for (const r of rows) {
    await db.delete(listInvites).where(and(eq(listInvites.listId, r.listId), eq(listInvites.userId, r.userId)));
    await db.delete(notifications).where(and(eq(notifications.userId, r.userId), eq(notifications.type, "list_invited"), sql`${notifications.payload}->>'slug' = ${r.slug}`));
  }
}

/** The same for smart lists shared with "Specific friends": invites between the two (and the invitations in the bell) end with the friendship or a block. */
async function dropViewInvitesBetween(db: Db, a: string, b: string) {
  const { savedViews, savedViewInvites } = schema;
  const rows = await db
    .select({ viewId: savedViews.id, userId: savedViewInvites.userId })
    .from(savedViewInvites)
    .innerJoin(savedViews, eq(savedViews.id, savedViewInvites.viewId))
    .where(or(and(eq(savedViews.userId, a), eq(savedViewInvites.userId, b)), and(eq(savedViews.userId, b), eq(savedViewInvites.userId, a))));
  for (const r of rows) {
    await db.delete(savedViewInvites).where(and(eq(savedViewInvites.viewId, r.viewId), eq(savedViewInvites.userId, r.userId)));
    await db.delete(notifications).where(and(eq(notifications.userId, r.userId), eq(notifications.type, "view_invited"), sql`${notifications.payload}->>'viewId' = ${r.viewId}`));
  }
}

/**
 * Blocking also ends collaboration between the two, both ways round, on each other's lists (a collaborator row is how the blocked person kept
 * edit rights; the list's owner can't see or remove a collaborator they blocked, and unblocking must not silently restore it). What they added
 * stays on the list. They can join again with the share link after an unblock, like anyone.
 */
async function dropCollaborationBetween(db: Db, a: string, b: string) {
  const { lists, listCollaborators } = schema;
  const mine = (owner: string, other: string) => db.delete(listCollaborators).where(and(eq(listCollaborators.userId, other), inArray(listCollaborators.listId, db.select({ id: lists.id }).from(lists).where(eq(lists.ownerId, owner)))));
  await mine(a, b);
  await mine(b, a);
}

async function selfInfo(db: Db, me: string) {
  const [r] = await db.select({ id: user.id, name: user.name, image: user.image }).from(user).where(eq(user.id, me));
  return r;
}

/* ───────── requests ───────── */

/**
 * Send a friend request. Idempotent: asking twice does nothing new; asking someone who already asked you accepts theirs.
 * Never to yourself; never to someone who blocked you (or whom you blocked): that looks like "not found".
 * A request they declined stays invisible to them and looks pending to you (no re-sending, no pestering).
 */
export async function sendFriendRequest(db: Db, me: string, handleRaw: unknown, now = new Date()): Promise<{ state: RelState }> {
  const target = await findByHandle(db, handleRaw);
  if (!target) throw new SocialError(NOT_FOUND);
  if (target.id === me) throw new SocialError("You can’t add yourself.");
  if (await isBlockedEitherWay(db, me, target.id)) throw new SocialError(NOT_FOUND);

  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await pairRow(db, me, target.id);
    const meInfo = await selfInfo(db, me);
    if (!row) {
      const [created] = await db.insert(fs).values({ requesterId: me, addresseeId: target.id, status: "pending", createdAt: now }).onConflictDoNothing().returning({ id: fs.id });
      if (!created) continue; // lost a race with a request in the other direction: look again
      await notifyFriend(db, target.id, "friend_request", meInfo);
      return { state: "outgoing" };
    }
    if (row.status === "accepted") return { state: "friends" };
    if (row.requesterId === me) return { state: "outgoing" }; // pending or declined: nothing to do
    if (row.status === "pending") {
      // They already asked me: that's a yes.
      const [done] = await db.update(fs).set({ status: "accepted", respondedAt: now }).where(and(eq(fs.id, row.id), eq(fs.status, "pending"))).returning({ id: fs.id });
      if (!done) continue; // it changed under us (cancelled / declined): look again
      await clearNotifications(db, me, target.id, ["friend_request"], "read");
      await notifyFriend(db, target.id, "friend_accepted", meInfo);
      return { state: "friends" };
    }
    // I declined them earlier and now ask them myself: the row turns around.
    const [turned] = await db
      .update(fs)
      .set({ requesterId: me, addresseeId: target.id, status: "pending", createdAt: now, respondedAt: null })
      .where(and(eq(fs.id, row.id), eq(fs.status, "declined")))
      .returning({ id: fs.id });
    if (!turned) continue;
    await notifyFriend(db, target.id, "friend_request", meInfo);
    return { state: "outgoing" };
  }
  throw new SocialError("Something went wrong. Please try again.");
}

/** Accept or decline a request ADDRESSED TO ME. Anyone else's request, or no request at all, is "not found". */
export async function respondToRequest(db: Db, me: string, handleRaw: unknown, accept: boolean, now = new Date()): Promise<{ state: RelState }> {
  const from = await findVisiblePerson(db, me, handleRaw);
  if (!from || from.id === me) throw new SocialError("That request isn’t there any more.");
  const [row] = await db
    .update(fs)
    .set({ status: accept ? "accepted" : "declined", respondedAt: now })
    .where(and(eq(fs.requesterId, from.id), eq(fs.addresseeId, me), eq(fs.status, "pending")))
    .returning({ id: fs.id });
  if (!row) {
    const existing = await pairRow(db, me, from.id);
    if (accept && existing?.status === "accepted") return { state: "friends" }; // accepting twice
    if (!accept && existing?.requesterId === from.id && existing.status === "declined") return { state: "none" };
    throw new SocialError("That request isn’t there any more.");
  }
  await clearNotifications(db, me, from.id, ["friend_request"], "read");
  if (accept) await notifyFriend(db, from.id, "friend_accepted", await selfInfo(db, me));
  return { state: accept ? "friends" : "none" };
}

/** Take back a request I sent (also one they declined). Idempotent. */
export async function cancelRequest(db: Db, me: string, handleRaw: unknown): Promise<{ state: RelState }> {
  const to = await findByHandle(db, handleRaw);
  if (!to || to.id === me) return { state: "none" };
  await db.delete(fs).where(and(eq(fs.requesterId, me), eq(fs.addresseeId, to.id), inArray(fs.status, ["pending", "declined"])));
  await clearNotifications(db, to.id, me, ["friend_request"], "delete");
  return { state: await relationState(db, me, to.id) };
}

/** End a friendship (either side). Idempotent. */
export async function removeFriend(db: Db, me: string, handleRaw: unknown): Promise<{ state: RelState }> {
  const other = await findByHandle(db, handleRaw);
  if (!other || other.id === me) return { state: "none" };
  await db.delete(fs).where(and(pair(me, other.id), eq(fs.status, "accepted")));
  await clearNotifications(db, me, other.id, ["friend_accepted"], "delete");
  await clearNotifications(db, other.id, me, ["friend_accepted"], "delete");
  await dropListInvitesBetween(db, me, other.id);
  await dropViewInvitesBetween(db, me, other.id);
  // Their reviews are no longer for each other's eyes: out of the day's bundles.
  await dropAuthorFromBundles(db, me, other.id);
  await dropAuthorFromBundles(db, other.id, me);
  return { state: await relationState(db, me, other.id) };
}

/* ───────── blocks ───────── */

/** Block someone: any friendship or request between you is deleted, and you disappear from each other. Idempotent. */
export async function blockUser(db: Db, me: string, handleRaw: unknown): Promise<void> {
  const other = await findByHandle(db, handleRaw);
  if (!other) throw new SocialError(NOT_FOUND);
  if (other.id === me) throw new SocialError("You can’t block yourself.");
  await db.insert(userBlocks).values({ blockerId: me, blockedId: other.id }).onConflictDoNothing();
  await db.delete(fs).where(pair(me, other.id));
  await clearNotifications(db, me, other.id, ["friend_request", "friend_accepted"], "delete");
  await clearNotifications(db, other.id, me, ["friend_request", "friend_accepted"], "delete");
  await dropListInvitesBetween(db, me, other.id);
  await dropViewInvitesBetween(db, me, other.id);
  await dropCollaborationBetween(db, me, other.id);
  await dropAuthorFromBundles(db, me, other.id);
  await dropAuthorFromBundles(db, other.id, me);
}

export async function unblockUser(db: Db, me: string, handleRaw: unknown): Promise<void> {
  const other = await findByHandle(db, handleRaw);
  if (!other) return;
  await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, me), eq(userBlocks.blockedId, other.id)));
}

export async function listBlocked(db: Db, me: string): Promise<Person[]> {
  const rows = await db
    .select({ name: user.name, image: user.image, handle: userSettings.handle })
    .from(userBlocks)
    .innerJoin(user, eq(user.id, userBlocks.blockedId))
    .innerJoin(userSettings, eq(userSettings.userId, userBlocks.blockedId))
    .where(and(eq(userBlocks.blockerId, me), isNotNull(userSettings.handle)))
    .orderBy(asc(user.name));
  return rows.map((r) => ({ handle: r.handle!, name: r.name, image: safeImage(r.image) }));
}

/* ───────── mutes ───────── */

/**
 * Mute a FRIEND: their activity and reviews disappear from my feed and I get no `friend_review` bell for them, while we stay friends.
 * Private: nothing about it is ever visible to them. Only friends can be muted (a stranger isn't in my feed anyway); idempotent.
 */
export async function muteFriend(db: Db, me: string, handleRaw: unknown): Promise<{ muted: true }> {
  const other = await findByHandle(db, handleRaw);
  if (!other || (await isBlockedEitherWay(db, me, other.id))) throw new SocialError(NOT_FOUND);
  if (other.id === me) throw new SocialError("You can’t mute yourself.");
  if ((await relationState(db, me, other.id)) !== "friends") throw new SocialError("You can only mute friends.");
  await db.insert(userMutes).values({ userId: me, mutedUserId: other.id }).onConflictDoNothing();
  await dropAuthorFromBundles(db, me, other.id); // their reviews already in today's bell
  return { muted: true };
}

/** Unmute (idempotent; an unknown handle is a no-op). */
export async function unmuteFriend(db: Db, me: string, handleRaw: unknown): Promise<{ muted: false }> {
  const other = await findByHandle(db, handleRaw);
  if (other) await db.delete(userMutes).where(and(eq(userMutes.userId, me), eq(userMutes.mutedUserId, other.id)));
  return { muted: false };
}

/** The people I muted (not anyone blocked either way, they don't exist for me), by name. Only ever my own rows. */
export async function listMuted(db: Db, me: string): Promise<Person[]> {
  const rows = await db
    .select({ name: user.name, image: user.image, handle: userSettings.handle })
    .from(userMutes)
    .innerJoin(user, eq(user.id, userMutes.mutedUserId))
    .innerJoin(userSettings, eq(userSettings.userId, userMutes.mutedUserId))
    .where(
      and(
        eq(userMutes.userId, me),
        isNotNull(userSettings.handle),
        notExists(
          db
            .select({ x: sql`1` })
            .from(userBlocks)
            .where(or(and(eq(userBlocks.blockerId, me), eq(userBlocks.blockedId, user.id)), and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedId, me)))),
        ),
      ),
    )
    .orderBy(asc(user.name));
  return rows.map((r) => ({ handle: r.handle!, name: r.name, image: safeImage(r.image) }));
}

/** The handles of the people I muted (to mark them in the Friends list and on a profile). */
export async function mutedHandles(db: Db, me: string): Promise<Set<string>> {
  return new Set((await listMuted(db, me)).map((p) => p.handle));
}

/* ───────── lists ───────── */

const otherId = (me: string) => sql<string>`case when ${fs.requesterId} = ${me} then ${fs.addresseeId} else ${fs.requesterId} end`;

async function listWhere(db: Db, me: string, where: ReturnType<typeof and>): Promise<(Person & { at: Date })[]> {
  const rows = await db
    .select({ name: user.name, image: user.image, handle: userSettings.handle, at: sql<Date>`coalesce(${fs.respondedAt}, ${fs.createdAt})` })
    .from(fs)
    .innerJoin(user, sql`${user.id} = ${otherId(me)}`)
    .innerJoin(userSettings, eq(userSettings.userId, user.id))
    .where(and(where, isNotNull(userSettings.handle)))
    .orderBy(asc(user.name), asc(userSettings.handle));
  return rows.map((r) => ({ handle: r.handle!, name: r.name, image: safeImage(r.image), at: new Date(r.at) }));
}

export const listFriends = (db: Db, me: string) => listWhere(db, me, and(eq(fs.status, "accepted"), or(eq(fs.requesterId, me), eq(fs.addresseeId, me))));
export const listIncoming = (db: Db, me: string) => listWhere(db, me, and(eq(fs.status, "pending"), eq(fs.addresseeId, me)));
/** Requests I sent that are still open (a declined one looks open to me). */
export const listOutgoing = (db: Db, me: string) => listWhere(db, me, and(inArray(fs.status, ["pending", "declined"]), eq(fs.requesterId, me)));

export async function pendingRequestCount(db: Db, me: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(fs)
    .where(and(eq(fs.addresseeId, me), eq(fs.status, "pending")));
  return r?.n ?? 0;
}

/* ───────── search ───────── */

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Rows per page of the Matinee users section in global search (and its "Load more"). */
export const USER_SEARCH_PAGE = 10;
/** Deepest `offset` the global search will page to. */
export const USER_SEARCH_MAX_OFFSET = 200;

/**
 * Find people by @handle or display name: case-insensitive, matches the start of the handle, of the name or of any word in it
 * (so "addle" finds "Jason Addleman": first name, last name or username), at least 2 characters, at most 20 results. Never
 * returns emails or internal ids; hides you, and anyone who blocked you or whom you blocked. The caller rate-limits.
 */
export async function searchPeople(db: Db, me: string, raw: unknown): Promise<(Person & { state: RelState })[]> {
  return (await searchUsers(db, me, peopleQuery.parse(raw), { limit: 20 })).users; // a bad query is an error here (the friends page shows it)
}

/**
 * The same search, paged (global search's "Matinee users" section): `limit` rows from `offset`, ordered by handle (unique, so
 * pages never overlap), plus `total` matches and whether more follow. A query that doesn't pass `peopleQuery` finds nobody.
 */
export async function searchUsers(
  db: Db,
  me: string,
  raw: unknown,
  { limit = USER_SEARCH_PAGE, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<{ users: (Person & { state: RelState })[]; total: number; hasMore: boolean }> {
  const parsed = peopleQuery.safeParse(raw);
  const lim = Math.min(Math.max(Math.floor(limit), 1), 50);
  const off = Math.min(Math.max(Math.floor(offset) || 0, 0), USER_SEARCH_MAX_OFFSET);
  if (!parsed.success) return { users: [], total: 0, hasMore: false }; // global search just finds nobody
  const q = parsed.data;
  const starts = `${likeEscape(q)}%`;
  const word = `% ${likeEscape(q)}%`;
  const rows = await db
    .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle, total: sql<number>`count(*) over ()::int` })
    .from(userSettings)
    .innerJoin(user, eq(user.id, userSettings.userId))
    .where(
      and(
        isNotNull(userSettings.handle),
        ne(userSettings.userId, me),
        or(ilike(userSettings.handle, starts), ilike(user.name, starts), ilike(user.name, word)),
        notExists(
          db
            .select({ x: sql`1` })
            .from(userBlocks)
            .where(or(and(eq(userBlocks.blockerId, me), eq(userBlocks.blockedId, user.id)), and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedId, me)))),
        ),
      ),
    )
    .orderBy(asc(userSettings.handle))
    .limit(lim)
    .offset(off);
  if (rows.length === 0) return { users: [], total: 0, hasMore: false };
  const ids = rows.map((r) => r.id);
  const rels = await db
    .select()
    .from(fs)
    .where(or(and(eq(fs.requesterId, me), inArray(fs.addresseeId, ids)), and(eq(fs.addresseeId, me), inArray(fs.requesterId, ids))));
  const byOther = new Map(rels.map((r) => [r.requesterId === me ? r.addresseeId : r.requesterId, r]));
  const total = rows[0].total;
  return {
    users: rows.map((r) => ({ handle: r.handle!, name: r.name, image: safeImage(r.image), state: stateOf(me, byOther.get(r.id)) })),
    total,
    hasMore: off + rows.length < total && off + rows.length <= USER_SEARCH_MAX_OFFSET, // the next offset must still be allowed
  };
}
