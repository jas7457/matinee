import { and, asc, desc, eq, ilike, inArray, isNotNull, notExists, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { DEFAULT_COUNTRY, effectiveCountry, parseCountry, type CountryCode } from "./countries";
import { isBlockedEitherWay } from "./friends";
import { LIST_LIMITS } from "./list-validation";
import { areFriends, blockedPair, INVITE_PAGE, likeEscape, ListError, personsByIds, type InviteCandidate, type ListPerson } from "./lists";
import { isEnabled } from "./notification-prefs";
import { pushSoon } from "./push-after";
import { dropViewNotifications, toView, type SavedView } from "./saved-views";
import { listedViewVisibilities, viewAccess, type ViewAccess } from "./smart-list-access";
import { safeImage, type Relation } from "./social";
import { inviteViewCandidatesInput, inviteViewInput, uninviteViewInput, viewId, visibilityViewInput } from "./view-params";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { savedViews, savedViewInvites, user, userSettings, friendships, notifications } = schema;

/**
 * Sharing smart lists. Same rules as lists (src/lib/lists.ts, src/lib/smart-list-access.ts): the acting user is the session's, every
 * input goes through zod (view-params.ts), SQL is parameterized, names are plain text, and a smart list the viewer may not open is the
 * same "not found" as one that doesn't exist. A viewer sees the OWNER's results: the saved filters, with `services=mine` resolved to the
 * owner's services (`ownerServices`).
 */
const NOT_FOUND = "That smart list doesn’t exist, or you can’t see it.";

export type ViewOwner = ListPerson & { /** Server side only (never sent to the browser). */ id: string };
export type ViewForViewer = { view: SavedView; owner: ViewOwner; access: ViewAccess; /** The owner's saved services as a comma list ("" = none): what `services=mine` means for everybody who opens the list. */ ownerServices: string; /** The owner's country (the default when they have not chosen): a viewer sees the owner's results, so availability and dates are the owner's country's too. */ ownerCountry: CountryCode };

/** A smart list as this viewer (signed in or not) may open it, or null: missing, malformed, private, not shared with them, blocked. All the same answer. */
export async function getViewForViewer(db: Db, viewerId: string | null, rawId: unknown): Promise<ViewForViewer | null> {
  const id = viewId.safeParse(rawId);
  if (!id.success) return null;
  const [r] = await db
    .select({ row: savedViews, name: user.name, image: user.image, handle: userSettings.handle, services: userSettings.services, country: userSettings.country })
    .from(savedViews)
    .innerJoin(user, eq(user.id, savedViews.userId))
    .leftJoin(userSettings, eq(userSettings.userId, savedViews.userId))
    .where(eq(savedViews.id, id.data));
  if (!r) return null;
  const ownerId = r.row.userId;
  let isFriend = false;
  let isInvited = false;
  let blocked = false;
  if (viewerId && viewerId !== ownerId) {
    const [inv, friend, block] = await Promise.all([
      db.select({ n: sql<number>`1` }).from(savedViewInvites).where(and(eq(savedViewInvites.viewId, r.row.id), eq(savedViewInvites.userId, viewerId))).limit(1),
      areFriends(db, viewerId, ownerId),
      isBlockedEitherWay(db, viewerId, ownerId),
    ]);
    isInvited = inv.length > 0;
    isFriend = friend;
    blocked = block;
  }
  const access = viewAccess({ ownerId, visibility: r.row.visibility as SavedView["visibility"] }, { userId: viewerId, isFriend, isInvited, blocked });
  if (!access.canView) return null;
  return { view: toView(r.row), owner: { id: ownerId, name: r.name, handle: r.handle, image: safeImage(r.image) }, access, ownerServices: (r.services ?? []).join(","), ownerCountry: effectiveCountry(parseCountry(r.country) ?? DEFAULT_COUNTRY) };
}

/* ───────── who can open it ───────── */

/** Owner only: change who can open a smart list. Leaving "Specific friends" takes the invitations out of people's bells (the invites themselves stay and apply again if it switches back). */
export async function setViewVisibility(db: Db, userId: string, raw: unknown, now = new Date()): Promise<SavedView> {
  const { id, visibility } = visibilityViewInput.parse(raw);
  const [before] = await db.select().from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
  if (!before) throw new ListError(NOT_FOUND);
  const [r] = await db.update(savedViews).set({ visibility, updatedAt: now }).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId))).returning();
  if (before.visibility === "invited" && visibility !== "invited") {
    const invitees = await db.select({ id: savedViewInvites.userId }).from(savedViewInvites).where(eq(savedViewInvites.viewId, id));
    await dropViewNotifications(db, id, invitees.map((r) => r.id));
  }
  return toView(r);
}

/** The friends invited to one of MY smart lists (owner only; empty for anyone else). */
export async function viewInvitees(db: Db, userId: string, rawId: unknown): Promise<ListPerson[]> {
  const id = viewId.safeParse(rawId);
  if (!id.success) return [];
  const rows = await db
    .select({ id: savedViewInvites.userId })
    .from(savedViewInvites)
    .innerJoin(savedViews, eq(savedViews.id, savedViewInvites.viewId))
    .where(and(eq(savedViewInvites.viewId, id.data), eq(savedViews.userId, userId)))
    .orderBy(asc(savedViewInvites.invitedAt));
  const people = await personsByIds(db, rows.map((r) => r.id));
  return rows.flatMap((r) => (people.get(r.id) ? [people.get(r.id)!] : []));
}

/** Owner only: invite friends (by @handle) to view the smart list. Friends only, never someone blocked or yourself; anything else is skipped quietly. Idempotent. */
export async function inviteToView(db: Db, userId: string, raw: unknown, now = new Date()): Promise<{ invited: number }> {
  const input = inviteViewInput.parse(raw);
  const [v] = await db.select().from(savedViews).where(and(eq(savedViews.id, input.id), eq(savedViews.userId, userId)));
  if (!v) throw new ListError(NOT_FOUND);
  if (v.visibility !== "invited") throw new ListError("Set “Who can see it” to Specific friends first, then invite people.");
  const wanted = await db.select({ id: userSettings.userId }).from(userSettings).where(inArray(userSettings.handle, input.handles));
  const ids = wanted.map((w) => w.id).filter((id) => id !== userId);
  if (!ids.length) return { invited: 0 };
  const fresh = await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`saved_view:${v.id}`}))`);
    // Re-checked under the lock: it may have been switched away from Specific friends, or a friendship ended, since the first look.
    const [cur] = await tx.select({ v: savedViews.visibility }).from(savedViews).where(and(eq(savedViews.id, v.id), eq(savedViews.userId, userId)));
    if (cur?.v !== "invited") throw new ListError("Set “Who can see it” to Specific friends first, then invite people.");
    const friendIds = (await Promise.all(ids.map(async (id) => ((await areFriends(tx, userId, id)) && !(await isBlockedEitherWay(tx, userId, id)) ? id : null)))).filter((x): x is string => !!x);
    const have = new Set((await tx.select({ id: savedViewInvites.userId }).from(savedViewInvites).where(eq(savedViewInvites.viewId, v.id))).map((r) => r.id));
    const add = friendIds.filter((id) => !have.has(id));
    if (have.size + add.length > LIST_LIMITS.invites) throw new ListError(`You can invite up to ${LIST_LIMITS.invites} friends to a smart list.`);
    if (add.length) await tx.insert(savedViewInvites).values(add.map((id) => ({ viewId: v.id, userId: id, invitedAt: now }))).onConflictDoNothing();
    return add;
  });
  for (const id of fresh) await notifyViewInvited(db, id, v.id, userId, now);
  return { invited: fresh.length };
}

/** Owner only: take a friend off the invites. They lose access at once; their invitation drops out of the bell (hidden while the invite is gone). Idempotent. */
export async function uninviteFromView(db: Db, userId: string, raw: unknown): Promise<void> {
  const input = uninviteViewInput.parse(raw);
  const [v] = await db.select({ id: savedViews.id }).from(savedViews).where(and(eq(savedViews.id, input.id), eq(savedViews.userId, userId)));
  if (!v) throw new ListError(NOT_FOUND);
  const [p] = await db.select({ id: userSettings.userId }).from(userSettings).where(eq(userSettings.handle, input.handle));
  if (!p) return;
  await db.delete(savedViewInvites).where(and(eq(savedViewInvites.viewId, v.id), eq(savedViewInvites.userId, p.id)));
}

/** Owner only: my friends (not blocked) for the invite picker, with a flag for the ones already invited; searched and paged on the server like a list's. */
export async function viewInviteCandidates(db: Db, userId: string, raw: unknown): Promise<{ friends: InviteCandidate[]; hasMore: boolean }> {
  const { id, q, offset } = inviteViewCandidatesInput.parse(raw);
  const [v] = await db.select({ id: savedViews.id }).from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId)));
  if (!v) throw new ListError(NOT_FOUND);
  const has = q ? `%${likeEscape(q.replace(/^@/, ""))}%` : null;
  const rows = await db
    .select({ id: user.id, name: user.name, image: user.image, handle: userSettings.handle, invited: sql<boolean>`exists (select 1 from saved_view_invites si where si.view_id = ${v.id} and si.user_id = ${user.id})` })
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

/* ───────── notification ───────── */

/** The same invitation isn't announced twice inside this window, however often the owner removes and re-invites the person. */
const INVITE_COOLDOWN_MS = 24 * 3_600_000;

/** `view_invited` for a friend the owner just invited: ids only in the payload; one per person and smart list, at most one per 24 hours (like `list_invited`). */
async function notifyViewInvited(db: Db, to: string, id: string, ownerId: string, now: Date) {
  if (!(await isEnabled(db, to, "view_invited"))) return; // the invitee's global toggle
  const same = and(eq(notifications.userId, to), eq(notifications.type, "view_invited"), sql`${notifications.payload}->>'viewId' = ${id}`);
  const [last] = await db.select({ createdAt: notifications.createdAt }).from(notifications).where(same).orderBy(desc(notifications.createdAt)).limit(1);
  if (last && now.getTime() - last.createdAt.getTime() < INVITE_COOLDOWN_MS) return;
  if (last) await db.delete(notifications).where(same);
  await db.insert(notifications).values({ userId: to, type: "view_invited", mediaType: "movie", tmdbId: null, payload: { viewId: id, userId: ownerId }, createdAt: now });
  await pushSoon(db, [to]);
}

/* ───────── listings ───────── */

export type SharedView = { view: SavedView; owner: ListPerson; /** The owner's saved services (comma list): what the list's "Follow my services" means for whoever reads it. */ ownerServices: string };

/** Smart lists a friend invited me to ("Shared with you" in my Library): `invited`, I have the invite, we're still friends, nobody blocked anybody. */
export async function sharedWithMe(db: Db, userId: string): Promise<SharedView[]> {
  const rows = await db
    .select({ row: savedViews, services: userSettings.services })
    .from(savedViewInvites)
    .innerJoin(savedViews, eq(savedViews.id, savedViewInvites.viewId))
    .leftJoin(userSettings, eq(userSettings.userId, savedViews.userId))
    .where(
      and(
        eq(savedViewInvites.userId, userId),
        eq(savedViews.visibility, "invited"),
        sql`exists (select 1 from friendships f where f.status = 'accepted' and ((f.requester_id = ${userId} and f.addressee_id = ${savedViews.userId}) or (f.addressee_id = ${userId} and f.requester_id = ${savedViews.userId})))`,
        notExists(blockedPair(db, userId, savedViews.userId as unknown as typeof user.id)),
      ),
    )
    .orderBy(desc(savedViewInvites.invitedAt))
    .limit(50);
  const people = await personsByIds(db, [...new Set(rows.map((r) => r.row.userId))]);
  return rows.flatMap((r) => (people.get(r.row.userId) ? [{ view: toView(r.row), owner: people.get(r.row.userId)!, ownerServices: (r.services ?? []).join(",") }] : []));
}

/** The smart lists on someone's profile for this viewer (the caller has already refused blocked pairs): public, plus friends-only ones for friends. */
/** The most smart lists a profile's Lists tab shows. */
export const PROFILE_SMART_LISTS_MAX = 50;

/** How many smart lists `profileSmartLists` shows (the Lists tab's count adds them to the lists). */
export async function profileSmartListCount(db: Db, ownerId: string, rel: Relation): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(savedViews).where(and(eq(savedViews.userId, ownerId), inArray(savedViews.visibility, listedViewVisibilities(rel))));
  return Math.min(r?.n ?? 0, PROFILE_SMART_LISTS_MAX);
}

export async function profileSmartLists(db: Db, ownerId: string, rel: Relation): Promise<{ views: SavedView[]; ownerServices: string }> {
  const [[s], rows] = await Promise.all([
    db.select({ services: userSettings.services }).from(userSettings).where(eq(userSettings.userId, ownerId)),
    db
    .select()
    .from(savedViews)
    .where(and(eq(savedViews.userId, ownerId), inArray(savedViews.visibility, listedViewVisibilities(rel))))
    .orderBy(desc(savedViews.updatedAt))
    .limit(PROFILE_SMART_LISTS_MAX),
  ]);
  return { views: rows.map(toView), ownerServices: (s?.services ?? []).join(",") };
}
