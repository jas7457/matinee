import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { ZodError } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { blockUser, removeFriend } from "./friends";
import { addItems, createList, deleteList, getListView, inviteCandidates, inviteFriends, joinList, leaveList, ListError, listsWithMovie, moveItem, myLists, pickerLists, profileLists, removeItem, uninviteFriend, updateList, type EnsureMovie } from "./lists";
import { LIST_LIMITS } from "./list-validation";
import { setNotificationPref } from "./notification-prefs";
import { listNotifications } from "./notifications";

const { movies, user, userSettings, friendships, userBlocks, notifications, lists, listItems, listInvites, listCollaborators } = schema;

/** "Specific friends": invited friends view (never edit), everybody else doesn't, revoking / unfriending / blocking takes it away. */
describe("specific friends (list invites, PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-list-invites-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });

  // o = owner; f = invited friend; g = another friend (not invited); h = a friend we invite later; c = collaborator; s = stranger; x = blocked
  const IDS = ["o", "f", "g", "h", "c", "s", "x"];
  const ok: EnsureMovie = async () => "ok";
  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(friendships);
    await db.delete(userBlocks);
    await db.delete(lists);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of IDS) {
      await db.insert(user).values({ id, name: `User ${id.toUpperCase()}`, email: `${id}@secret.example`, image: null });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    for (const f of ["f", "g", "h", "c"]) await db.insert(friendships).values({ requesterId: "o", addresseeId: f, status: "accepted" });
    await db.insert(movies).values([1, 2, 3].map((n) => ({ tmdbId: n, title: `Movie ${n}`, sortTitle: `movie ${n}`, runtime: 90 + n }))).onConflictDoNothing();
  });

  async function mk(over: Record<string, unknown> = {}) {
    const { slug } = await createList(db, "o", { name: "Movie night", visibility: "invited", ...over });
    return slug;
  }
  const view = (u: string | null, slug: string) => getListView(db, u, slug);
  const invite = (slug: string, ...handles: string[]) => inviteFriends(db, "o", { slug, handles });

  describe("access", () => {
    it("an invited friend can view (and only view); other friends, strangers and signed-out visitors can't", async () => {
      const slug = await mk();
      await addItems(db, "o", { slug, tmdbIds: [1] }, ok);
      expect(await view("f", slug)).toBeNull(); // not invited yet
      expect(await invite(slug, "f_user")).toEqual({ invited: 1 });
      const v = await view("f", slug);
      expect(v).not.toBeNull();
      expect(v!.access).toMatchObject({ role: "viewer", canView: true, canAdd: false, canEditDetails: false, canReorder: false, canDelete: false, canLeave: true });
      expect(v!.shareToken).toBeNull(); // no link to hand around
      for (const u of ["g", "s", "x", "c", null]) expect(await view(u, slug), String(u)).toBeNull();
      expect((await view("o", slug))!.access.role).toBe("owner");
    });
    it("an invited friend can't add, remove, reorder, edit, regenerate or delete", async () => {
      const slug = await mk();
      await addItems(db, "o", { slug, tmdbIds: [1, 2] }, ok);
      await invite(slug, "f_user");
      await expect(addItems(db, "f", { slug, tmdbIds: [3] }, ok)).rejects.toThrow(/can’t add/);
      await expect(removeItem(db, "f", { slug, tmdbId: 1 })).rejects.toBeInstanceOf(ListError);
      await expect(moveItem(db, "f", { slug, tmdbId: 1, to: 1 })).rejects.toBeInstanceOf(ListError);
      await expect(updateList(db, "f", { slug, name: "Mine" })).rejects.toThrow(/Only the owner/);
      await expect(inviteFriends(db, "f", { slug, handles: ["g_user"] })).rejects.toBeInstanceOf(ListError);
      await expect(uninviteFriend(db, "f", { slug, handle: "f_user" })).rejects.toBeInstanceOf(ListError);
      await expect(inviteCandidates(db, "f", { slug })).rejects.toBeInstanceOf(ListError);
      await deleteList(db, "f", { slug }); // scoped to the owner in SQL
      expect(await db.select().from(lists)).toHaveLength(1);
      expect(await db.select().from(listItems)).toHaveLength(2);
    });
    it("a stranger can't invite themselves or anyone else (the same 'not found' as a missing list)", async () => {
      const slug = await mk();
      await expect(inviteFriends(db, "s", { slug, handles: ["s_user"] })).rejects.toThrow(/doesn’t exist/);
      expect(await db.select().from(listInvites)).toHaveLength(0);
    });
    it("the invite only counts while the list is Specific friends (changing it hides the list, changing back restores it)", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await updateList(db, "o", { slug, visibility: "private" });
      expect(await view("f", slug)).toBeNull();
      await updateList(db, "o", { slug, visibility: "invited" });
      expect(await view("f", slug)).not.toBeNull();
      // On a friends list everybody who is a friend sees it anyway.
      await updateList(db, "o", { slug, visibility: "friends" });
      expect(await view("g", slug)).not.toBeNull();
    });
    it("revoking removes access at once (and the invite notification)", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      expect((await listNotifications(db, "f")).map((n) => n.type)).toEqual(["list_invited"]);
      await uninviteFriend(db, "o", { slug, handle: "@F_user" });
      expect(await view("f", slug)).toBeNull();
      expect(await listNotifications(db, "f")).toHaveLength(0);
      await uninviteFriend(db, "o", { slug, handle: "f_user" }); // idempotent
      await uninviteFriend(db, "o", { slug, handle: "nobody_here" });
    });
    it("unfriending revokes the invite for good (becoming friends again doesn't bring it back)", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await removeFriend(db, "f", "o_user");
      expect(await view("f", slug)).toBeNull();
      expect(await db.select().from(listInvites)).toHaveLength(0);
      expect(await listNotifications(db, "f")).toHaveLength(0);
      await db.insert(friendships).values({ requesterId: "f", addresseeId: "o", status: "accepted" });
      expect(await view("f", slug)).toBeNull();
    });
    it("blocking (either way) excludes the invited person", async () => {
      const slug = await mk();
      await invite(slug, "f_user", "g_user");
      await blockUser(db, "f", "o_user"); // they block the owner
      await blockUser(db, "o", "g_user"); // the owner blocks them
      expect(await view("f", slug)).toBeNull();
      expect(await view("g", slug)).toBeNull();
      expect(await db.select().from(listInvites)).toHaveLength(0);
    });
    it("a block without the friendship row (stale data) still wins", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await db.insert(userBlocks).values({ blockerId: "o", blockedId: "f" });
      expect(await view("f", slug)).toBeNull();
      expect((await myLists(db, "f")).map((l) => l.slug)).toEqual([]);
    });
    it("an invited friend can take themselves off the list; the owner can invite them again", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await leaveList(db, "f", { slug });
      expect(await view("f", slug)).toBeNull();
      expect(await listNotifications(db, "f")).toHaveLength(0);
      expect(await invite(slug, "f_user")).toEqual({ invited: 1 });
      expect(await view("f", slug)).not.toBeNull();
      expect((await listNotifications(db, "f")).map((n) => n.type)).toEqual(["list_invited"]); // a fresh invite notifies again
    });
    it("the owner can't 'leave' their own list (only delete); delete is owner-only and removes invites", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await leaveList(db, "o", { slug });
      expect(await db.select().from(lists)).toHaveLength(1);
      await deleteList(db, "s", { slug });
      await deleteList(db, "g", { slug });
      expect(await db.select().from(lists)).toHaveLength(1);
      await deleteList(db, "o", { slug });
      expect(await db.select().from(lists)).toHaveLength(0);
      expect(await db.select().from(listInvites)).toHaveLength(0);
      expect(await listNotifications(db, "f")).toHaveLength(0);
    });
  });

  describe("inviting", () => {
    it("only friends: strangers, unknown handles, yourself and blocked people are skipped; repeats are idempotent", async () => {
      const slug = await mk();
      await db.insert(userBlocks).values({ blockerId: "o", blockedId: "h" });
      expect(await invite(slug, "s_user", "nobody_here", "o_user", "h_user")).toEqual({ invited: 0 });
      expect(await invite(slug, "f_user", "f_user", "g_user")).toEqual({ invited: 2 });
      expect(await invite(slug, "f_user")).toEqual({ invited: 0 });
      expect(await db.select().from(listInvites)).toHaveLength(2);
    });
    it("validates input (zod): handles must look like handles, at most 25 at once, none is an error", async () => {
      const slug = await mk();
      await expect(inviteFriends(db, "o", { slug, handles: [] })).rejects.toBeInstanceOf(ZodError);
      await expect(inviteFriends(db, "o", { slug, handles: ["bad handle!"] })).rejects.toBeInstanceOf(ZodError);
      await expect(inviteFriends(db, "o", { slug, handles: Array.from({ length: 26 }, (_, i) => `u${i}_xx`) })).rejects.toBeInstanceOf(ZodError);
      await expect(inviteFriends(db, "o", { slug: "nope", handles: ["f_user"] })).rejects.toBeInstanceOf(ZodError);
      await expect(inviteFriends(db, "o", { slug, handles: ["f_user"], extra: 1 })).resolves.toEqual({ invited: 1 });
    });
    it("is capped per list", async () => {
      const slug = await mk();
      const [{ id }] = await db.select({ id: lists.id }).from(lists).where(eq(lists.slug, slug));
      const ids = Array.from({ length: LIST_LIMITS.invites }, (_, i) => `bulk${i}`);
      for (const b of ids) {
        await db.insert(user).values({ id: b, name: b, email: `${b}@x.example` });
        await db.insert(friendships).values({ requesterId: "o", addresseeId: b, status: "accepted" });
        await db.insert(listInvites).values({ listId: id, userId: b });
      }
      await expect(invite(slug, "f_user")).rejects.toThrow(/up to 50/);
    });
    it("the owner's picker lists friends (not strangers, not blocked) with the invited flagged", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await db.insert(friendships).values({ requesterId: "s", addresseeId: "o", status: "pending" });
      const c = await inviteCandidates(db, "o", { slug });
      expect(c.map((p) => [p.handle, p.invited]).sort()).toEqual([["c_user", false], ["f_user", true], ["g_user", false], ["h_user", false]]);
      expect(JSON.stringify(c)).not.toMatch(/secret\.example|"id"/); // no emails, no internal ids
    });
    it("people lists: the owner sees who is invited, nobody else does", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      expect((await view("o", slug))!.invited.map((p) => p.handle)).toEqual(["f_user"]);
      expect((await view("f", slug))!.invited).toEqual([]);
    });
  });

  describe("notifications", () => {
    it("the invited friend gets one list_invited (list slug + the owner's id, no TMDB data), shown with the owner and the list's current name", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await invite(slug, "f_user"); // again: no second one
      const rows = await db.select().from(notifications).where(eq(notifications.userId, "f"));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ type: "list_invited", tmdbId: null, payload: { slug, userId: "o" } });
      expect(Object.keys(rows[0].payload).sort()).toEqual(["slug", "userId"]);
      await updateList(db, "o", { slug, name: "Renamed" });
      const n = await listNotifications(db, "f");
      expect(n[0]).toMatchObject({ type: "list_invited", actor: { handle: "o_user", name: "User O" }, list: { slug, name: "Renamed" } });
      expect(await listNotifications(db, "g")).toHaveLength(0);
      expect(await listNotifications(db, "o")).toHaveLength(0);
    });
    it("it drops out of the bell when the list stops being Specific friends or is deleted", async () => {
      const slug = await mk();
      await invite(slug, "f_user");
      await updateList(db, "o", { slug, visibility: "private" });
      expect(await listNotifications(db, "f")).toHaveLength(0);
    });
    it("respects the invitee's switch (the list is still shared, they just aren't pinged)", async () => {
      await setNotificationPref(db, "f", "list_invited", false);
      const slug = await mk();
      await invite(slug, "f_user");
      expect(await db.select().from(notifications)).toHaveLength(0);
      expect(await view("f", slug)).not.toBeNull();
    });
  });

  describe("listings", () => {
    it("the invited friend finds it in their Library (viewer, not editable), not in the add-to-list picker; others don't see it anywhere", async () => {
      const slug = await mk();
      await addItems(db, "o", { slug, tmdbIds: [1] }, ok);
      await invite(slug, "f_user");
      const mine = await myLists(db, "f");
      expect(mine.map((l) => [l.slug, l.role])).toEqual([[slug, "viewer"]]);
      expect(await pickerLists(db, "f", 1)).toEqual([]);
      expect(await myLists(db, "g")).toEqual([]);
      expect((await listsWithMovie(db, "f", 1)).map((l) => l.slug)).toEqual([slug]);
      for (const u of ["g", "s", null]) expect(await listsWithMovie(db, u, 1), String(u)).toEqual([]);
      expect((await myLists(db, "o")).map((l) => l.role)).toEqual(["owner"]);
    });
    it("never on the owner's profile for friends or strangers, only for the owner", async () => {
      await mk();
      expect(await profileLists(db, "o", "friend")).toEqual([]);
      expect(await profileLists(db, "o", "none")).toEqual([]);
      expect(await profileLists(db, "o", "self")).toHaveLength(1);
    });
    it("a collaborator who is also invited is listed once, as a collaborator", async () => {
      const slug = await mk({ collaborative: true });
      const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
      await joinList(db, "c", { slug, token: row.shareToken });
      await invite(slug, "c_user");
      expect((await myLists(db, "c")).map((l) => l.role)).toEqual(["collaborator"]);
    });
  });

  describe("collaborators shown on a list", () => {
    it("people the viewer blocked (or who blocked them) are left out; everyone else is there", async () => {
      const slug = await mk({ collaborative: true, visibility: "public" });
      const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
      for (const u of ["c", "g", "h"]) await joinList(db, u, { slug, token: row.shareToken });
      expect((await view("s", slug))!.collaborators.map((p) => p.handle)).toEqual(["c_user", "g_user", "h_user"]);
      await db.insert(userBlocks).values({ blockerId: "s", blockedId: "g" });
      await db.insert(userBlocks).values({ blockerId: "h", blockedId: "s" });
      expect((await view("s", slug))!.collaborators.map((p) => p.handle)).toEqual(["c_user"]);
      expect((await view("f", slug))!.collaborators).toHaveLength(3);
      expect((await db.select().from(listCollaborators).where(and(eq(listCollaborators.listId, row.id))))).toHaveLength(3); // nothing was removed
    });
  });
});
