import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { blockUser, removeFriend } from "./friends";
import { ListError } from "./lists";
import { queryMovies, countMovies } from "./movies-query";
import { parseFilters } from "./movie-filters";
import { setNotificationPref } from "./notification-prefs";
import { listNotifications, unreadCount } from "./notifications";
import { createView, deleteView, getView } from "./saved-views";
import { getViewForViewer, inviteToView, profileSmartListCount, profileSmartLists, setViewVisibility, sharedWithMe, uninviteFromView, viewInviteCandidates, viewInvitees } from "./shared-views";
import { resolveViewParams } from "./view-params";
import { smartListMetadata } from "./page-title";
import { smartListMetadataFor, smartListPreviewOf } from "./smart-list-meta";
import { loadSummaryNames } from "./smart-list-data";

const { user, userSettings, friendships, userBlocks, notifications, savedViews, savedViewInvites, movies, availability, providers, services, userNotInterested } = schema;

describe("shared smart lists (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-shared-views-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });

  // o = owner; f = invited friend; g = another friend (not invited); s = stranger; x = blocked by the owner
  const IDS = ["o", "f", "g", "s", "x"];
  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(friendships);
    await db.delete(userBlocks);
    await db.delete(savedViews);
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of IDS) {
      await db.insert(user).values({ id, name: `User ${id.toUpperCase()}`, email: `${id}@secret.example`, image: null });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    for (const f of ["f", "g", "x"]) await db.insert(friendships).values({ requesterId: "o", addresseeId: f, status: "accepted" });
    await db.insert(userBlocks).values({ blockerId: "o", blockedId: "x" });
    await db.delete(friendships).where(eq(friendships.addresseeId, "x")); // blocking ended it, like the app does
  });

  async function mk(visibility?: string) {
    const r = await createView(db, "o", { scope: "home", name: "Short horror", params: { genres: "27", lang: "all" } });
    if (!r.ok) throw new Error("save failed");
    if (visibility) await setViewVisibility(db, "o", { id: r.view.id, visibility });
    return r.view.id;
  }
  const open = (u: string | null, id: string) => getViewForViewer(db, u, id);

  describe("who can open it", () => {
    it("private: only the owner; everyone else (stranger, friend, signed out, malformed) gets the same null", async () => {
      const id = await mk();
      expect((await open("o", id))?.access.role).toBe("owner");
      for (const u of ["f", "g", "s", "x", null]) expect(await open(u, id), String(u)).toBeNull();
      expect(await open("o", "nope")).toBeNull();
      expect(await open("o", crypto.randomUUID())).toBeNull();
    });
    it("Specific friends: only the invited friend (and only while friends); a blocked or not-invited friend, a stranger, signed out can't", async () => {
      const id = await mk("invited");
      expect(await open("f", id)).toBeNull(); // not invited yet
      expect(await inviteToView(db, "o", { id, handles: ["f_user"] })).toEqual({ invited: 1 });
      const v = await open("f", id);
      expect(v?.access).toEqual({ role: "viewer", canView: true, canManage: false });
      for (const u of ["g", "s", "x", null]) expect(await open(u, id), String(u)).toBeNull();
      await removeFriend(db, "o", "f_user"); // unfriending revokes it
      expect(await open("f", id)).toBeNull();
    });
    it("Friends: friends yes; strangers, signed-out and blocked no", async () => {
      const id = await mk("friends");
      expect((await open("f", id))?.access.role).toBe("viewer");
      expect((await open("g", id))?.access.role).toBe("viewer");
      for (const u of ["s", "x", null]) expect(await open(u, id), String(u)).toBeNull();
    });
    it("Anyone with the link: signed out and strangers can open it; a blocked person can't", async () => {
      const id = await mk("link");
      for (const u of ["f", "s", null]) expect((await open(u, id))?.access.role, String(u)).toBe("viewer");
      expect(await open("x", id)).toBeNull();
    });
    it("Public: everyone but a blocked person", async () => {
      const id = await mk("public");
      for (const u of ["f", "s", null]) expect((await open(u, id))?.access.role, String(u)).toBe("viewer");
      expect(await open("x", id)).toBeNull();
    });
    it("blocking someone after the fact shuts them out at once, even on a public list", async () => {
      const id = await mk("public");
      expect(await open("s", id)).not.toBeNull();
      await blockUser(db, "s", "o_user");
      expect(await open("s", id)).toBeNull();
    });
    it("the viewer gets the owner's name and handle, never the owner's id in the DTO", async () => {
      const id = await mk("public");
      const v = await open(null, id);
      expect(v?.owner).toMatchObject({ name: "User O", handle: "o_user" });
      expect(JSON.stringify(v?.view)).not.toContain('"o"');
    });
  });

  describe("owner-only changes", () => {
    it("a viewer (or stranger) can't change who can see it, invite, uninvite or list candidates: the same 'not found'", async () => {
      const id = await mk("invited");
      await inviteToView(db, "o", { id, handles: ["f_user"] });
      for (const u of ["f", "g", "s"]) {
        await expect(setViewVisibility(db, u, { id, visibility: "public" })).rejects.toBeInstanceOf(ListError);
        await expect(inviteToView(db, u, { id, handles: ["g_user"] })).rejects.toBeInstanceOf(ListError);
        await expect(uninviteFromView(db, u, { id, handle: "f_user" })).rejects.toBeInstanceOf(ListError);
        await expect(viewInviteCandidates(db, u, { id })).rejects.toBeInstanceOf(ListError);
        expect(await viewInvitees(db, u, id)).toEqual([]);
        expect(await deleteView(db, u, { id })).toMatchObject({ ok: false });
      }
      expect((await getView(db, "o", id))?.visibility).toBe("invited");
      expect(await db.select().from(savedViews)).toHaveLength(1);
    });
    it("the visibility must be one of the five", async () => {
      const id = await mk();
      await expect(setViewVisibility(db, "o", { id, visibility: "everyone" })).rejects.toThrow();
      for (const v of ["invited", "friends", "link", "public", "private"]) expect((await setViewVisibility(db, "o", { id, visibility: v })).visibility).toBe(v);
    });
    it("invites need Specific friends, friends only (not strangers, not the owner, not the blocked), at most once", async () => {
      const id = await mk("friends");
      await expect(inviteToView(db, "o", { id, handles: ["f_user"] })).rejects.toThrow(/Specific friends first/);
      await setViewVisibility(db, "o", { id, visibility: "invited" });
      expect(await inviteToView(db, "o", { id, handles: ["f_user", "s_user", "o_user", "x_user", "nobody"] })).toEqual({ invited: 1 });
      expect(await inviteToView(db, "o", { id, handles: ["f_user"] })).toEqual({ invited: 0 });
      expect((await viewInvitees(db, "o", id)).map((p) => p.handle)).toEqual(["f_user"]);
      const { friends } = await viewInviteCandidates(db, "o", { id });
      expect(friends.map((f) => [f.handle, f.invited])).toEqual([["f_user", true], ["g_user", false]]);
      await uninviteFromView(db, "o", { id, handle: "f_user" });
      expect(await open("f", id)).toBeNull();
      expect(await viewInvitees(db, "o", id)).toEqual([]);
    });
  });

  describe("invitation notifications (ids only)", () => {
    it("the invitee gets one view_invited with ids only; it shows with the list's CURRENT name and goes away with the access", async () => {
      const id = await mk("invited");
      await inviteToView(db, "o", { id, handles: ["f_user", "g_user"] });
      const [n] = await db.select().from(notifications).where(eq(notifications.userId, "f"));
      expect(n).toMatchObject({ type: "view_invited", payload: { viewId: id, userId: "o" } });
      expect(JSON.stringify(n.payload)).not.toContain("Short horror");
      expect(await unreadCount(db, "f")).toBe(1);
      const items = await listNotifications(db, "f");
      expect(items).toMatchObject([{ type: "view_invited", view: { id, name: "Short horror" }, actor: { handle: "o_user" } }]);
      // revoked: out of the bell and the badge
      await uninviteFromView(db, "o", { id, handle: "f_user" });
      expect(await listNotifications(db, "f")).toEqual([]);
      expect(await unreadCount(db, "f")).toBe(0);
    });
    it("switching away from Specific friends, deleting the list, unfriending and blocking all drop it; the invitee's switch turns it off; re-inviting inside a day doesn't ping twice", async () => {
      const id = await mk("invited");
      await inviteToView(db, "o", { id, handles: ["f_user"] });
      await setViewVisibility(db, "o", { id, visibility: "friends" });
      expect(await db.select().from(notifications)).toHaveLength(0);
      await setViewVisibility(db, "o", { id, visibility: "invited" });
      await uninviteFromView(db, "o", { id, handle: "f_user" });
      await inviteToView(db, "o", { id, handles: ["f_user"] });
      await uninviteFromView(db, "o", { id, handle: "f_user" });
      await inviteToView(db, "o", { id, handles: ["f_user"] });
      expect(await db.select().from(notifications)).toHaveLength(1);
      await removeFriend(db, "o", "f_user");
      expect(await db.select().from(notifications)).toHaveLength(0);
      expect(await db.select().from(savedViewInvites)).toHaveLength(0);
      // off for the invitee
      await setNotificationPref(db, "g", "view_invited", false);
      await inviteToView(db, "o", { id, handles: ["g_user"] });
      expect(await db.select().from(notifications)).toHaveLength(0);
      expect(await open("g", id)).not.toBeNull(); // still invited, just not told
      await deleteView(db, "o", { id });
      expect(await db.select().from(savedViewInvites)).toHaveLength(0);
    });
    it("deleting a list drops the invitees' notifications only: other lists' invitations and unrelated rows stay, a malformed payload never throws", async () => {
      const a = await mk("invited");
      const b = await createView(db, "o", { scope: "tv", name: "Dramas", params: {} });
      if (!b.ok) throw new Error();
      await setViewVisibility(db, "o", { id: b.view.id, visibility: "invited" });
      await inviteToView(db, "o", { id: a, handles: ["f_user"] });
      await inviteToView(db, "o", { id: b.view.id, handles: ["f_user", "g_user"] });
      // a row nobody would write, and one for an unrelated person that names the same list (it is not an invitee's)
      await db.insert(notifications).values({ userId: "s", type: "view_invited", mediaType: "movie", tmdbId: null, payload: { viewId: "not-a-uuid" } });
      await db.insert(notifications).values({ userId: "s", type: "view_invited", mediaType: "movie", tmdbId: null, payload: { viewId: a } });
      expect(await unreadCount(db, "s")).toBe(0); // hidden and harmless
      expect(await listNotifications(db, "s")).toEqual([]);
      await deleteView(db, "o", { id: a });
      const left = await db.select().from(notifications);
      expect(left.filter((n: { userId: string }) => n.userId === "f")).toHaveLength(1); // the other list's invitation
      expect(left.filter((n: { userId: string }) => n.userId === "g")).toHaveLength(1);
      expect(left.filter((n: { userId: string }) => n.userId === "s")).toHaveLength(2); // not an invitee: not looked at
      expect(await unreadCount(db, "f")).toBe(1);
    });
    it("deleting a list nobody was invited to touches no notification at all", async () => {
      const id = await mk("friends");
      await db.insert(notifications).values({ userId: "f", type: "view_invited", mediaType: "movie", tmdbId: null, payload: { viewId: id } });
      await deleteView(db, "o", { id });
      expect(await db.select().from(notifications)).toHaveLength(1);
    });
    it("blocking the invitee ends the invite and the notification", async () => {
      const id = await mk("invited");
      await inviteToView(db, "o", { id, handles: ["f_user"] });
      await blockUser(db, "o", "f_user");
      expect(await db.select().from(savedViewInvites)).toHaveLength(0);
      expect(await db.select().from(notifications).where(and(eq(notifications.userId, "f")))).toHaveLength(0);
    });
  });

  describe("listings", () => {
    it("Shared with you: only lists I'm invited to, while still friends", async () => {
      const a = await mk("invited");
      const other = await createView(db, "o", { scope: "tv", name: "Dramas", params: {} });
      if (!other.ok) throw new Error();
      await setViewVisibility(db, "o", { id: other.view.id, visibility: "friends" }); // friends-only lists are not "shared with me" listings
      await inviteToView(db, "o", { id: a, handles: ["f_user"] });
      expect((await sharedWithMe(db, "f")).map((s) => [s.view.id, s.owner.handle])).toEqual([[a, "o_user"]]);
      expect(await sharedWithMe(db, "g")).toEqual([]);
      await removeFriend(db, "o", "f_user");
      expect(await sharedWithMe(db, "f")).toEqual([]);
    });
    it("a profile lists public smart lists for everyone, friends-only ones for friends, never link / invited / private", async () => {
      const mkNamed = async (name: string, visibility: string) => {
        const r = await createView(db, "o", { scope: "home", name, params: {} });
        if (!r.ok) throw new Error();
        await setViewVisibility(db, "o", { id: r.view.id, visibility });
      };
      for (const v of ["private", "invited", "link", "friends", "public"]) await mkNamed(`N-${v}`, v);
      const names = async (rel: "self" | "friend" | "none") => (await profileSmartLists(db, "o", rel)).views.map((v) => v.name).sort();
      expect(await names("none")).toEqual(["N-public"]);
      expect(await names("friend")).toEqual(["N-friends", "N-public"]);
      expect(await names("self")).toHaveLength(5);
      // the Lists tab's count is what the group shows
      expect(await profileSmartListCount(db, "o", "none")).toBe(1);
      expect(await profileSmartListCount(db, "o", "friend")).toBe(2);
      expect(await profileSmartListCount(db, "o", "self")).toBe(5);
    });
  });

  describe("link preview / tab title (from the visitor's own lookup)", () => {
    const meta = async (viewer: string | null, id: string) => smartListMetadataFor(await open(viewer, id), () => loadSummaryNames(db));
    it("a blocked viewer of a public list gets the generic card and no name anywhere, like a signed-out visitor sees a public one", async () => {
      const id = await mk("public");
      const blocked = await meta("x", id);
      expect(blocked).toEqual(smartListMetadata(null, null));
      expect(JSON.stringify(blocked)).not.toContain("Short horror");
      expect(JSON.stringify(blocked)).not.toContain("User O");
      expect(blocked.openGraph).toMatchObject({ title: "A smart list on Matinee" });
      for (const v of [null, "s", "f", "o"]) expect(await meta(v, id), String(v)).toMatchObject({ openGraph: { title: "Short horror", description: expect.stringContaining("by User O") }, title: "Short horror · Smart list · Matinee" });
    });
    it("only link / public lists get a preview; friends, invited and private ones give the viewer the tab title but the generic card", async () => {
      for (const v of ["private", "invited", "friends"]) {
        const r = await createView(db, "o", { scope: "tv", name: `N ${v}`, params: {} });
        if (!r.ok) throw new Error();
        await setViewVisibility(db, "o", { id: r.view.id, visibility: v });
        if (v === "invited") await inviteToView(db, "o", { id: r.view.id, handles: ["f_user"] });
        const m = await meta("f", r.view.id);
        if (v === "private") expect(m.title).toBe("Smart list · Matinee");
        else expect(m.title).toBe(`N ${v} · Smart list · Matinee`);
        expect(m.openGraph).toMatchObject({ title: "A smart list on Matinee" });
        expect(smartListPreviewOf(await open("f", r.view.id))).toBeNull();
      }
    });
  });

  describe("a viewer sees the OWNER's results", () => {
    it("the viewer's own Not interested applies, never the owner's", async () => {
      for (const id of [1, 2, 3]) await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, homeReleaseDate: "2026-11-01", firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en", tmdbPopularity: 1 }).onConflictDoNothing();
      await db.delete(userNotInterested);
      await db.insert(userNotInterested).values([{ userId: "o", mediaType: "movie", tmdbId: 1 }, { userId: "f", mediaType: "movie", tmdbId: 2 }]);
      const r = await createView(db, "o", { scope: "home", name: "All", params: { lang: "all", released: "all", critics: "0", audience: "0", votes: "0" } });
      if (!r.ok) throw new Error();
      await setViewVisibility(db, "o", { id: r.view.id, visibility: "friends" });
      const v = await open("f", r.view.id);
      const f = parseFilters(resolveViewParams(v!.view.params, v!.ownerServices), "home");
      const ids = async (u: string | null) => (await queryMovies(db, f, { country: "US", scope: "home", userId: u })).items.map((m: { tmdbId: number }) => m.tmdbId).sort();
      expect(await ids("f")).toEqual([1, 3]); // the viewer's 2 is gone; the owner's 1 is still there for them
      expect(await ids("o")).toEqual([2, 3]);
      expect(await ids(null)).toEqual([1, 2, 3]);
      expect(await countMovies(db, f, "US", "home", "f")).toBe(2);
      await db.delete(userNotInterested);
    });
    it("the owner's country comes with the list (the default until they choose), so availability and dates are theirs", async () => {
      const r = await createView(db, "o", { scope: "home", name: "Where", params: { lang: "all", released: "all", critics: "0", audience: "0", votes: "0" } });
      if (!r.ok) throw new Error();
      await setViewVisibility(db, "o", { id: r.view.id, visibility: "friends" });
      await db.update(userSettings).set({ country: null }).where(eq(userSettings.userId, "o"));
      expect((await open("f", r.view.id))?.ownerCountry).toBe("US");
      await db.update(userSettings).set({ country: "CA" }).where(eq(userSettings.userId, "o"));
      await db.update(userSettings).set({ country: "US" }).where(eq(userSettings.userId, "f"));
      expect((await open("f", r.view.id))?.ownerCountry).toBe("CA"); // not the viewer's US
      await db.update(userSettings).set({ country: null }).where(eq(userSettings.userId, "o"));
    });
    it("'Follow my services' resolves to the owner's services, not the viewer's", async () => {
      await db.insert(services).values([{ key: "netflix", name: "Netflix", sortOrder: 1 }, { key: "hulu", name: "Hulu", sortOrder: 2 }]).onConflictDoNothing();
      await db.insert(providers).values([{ id: 8, name: "Netflix", serviceKey: "netflix" }, { id: 15, name: "Hulu", serviceKey: "hulu" }]).onConflictDoNothing();
      for (const [id, p] of [[1, 8], [2, 15]] as const) {
        await db.insert(movies).values({ tmdbId: id, title: `M${id}`, sortTitle: `m${id}`, homeReleaseDate: "2026-11-01", firstUsReleaseDate: "2026-01-01", isListed: true, isAvailable: true, originalLanguage: "en", tmdbPopularity: 1 }).onConflictDoNothing();
        await db.insert(availability).values({ movieId: id, providerId: p, type: "flatrate" }).onConflictDoNothing();
      }
      await db.update(userSettings).set({ services: ["netflix"] }).where(eq(userSettings.userId, "o"));
      await db.update(userSettings).set({ services: ["hulu"] }).where(eq(userSettings.userId, "f"));
      const r = await createView(db, "o", { scope: "home", name: "Mine", params: { services: "mine", lang: "all", released: "all", critics: "0", audience: "0", votes: "0" } });
      if (!r.ok) throw new Error();
      await setViewVisibility(db, "o", { id: r.view.id, visibility: "friends" });
      const v = await open("f", r.view.id);
      expect(v?.ownerServices).toBe("netflix");
      const params = resolveViewParams(v!.view.params, v!.ownerServices);
      expect(params.services).toBe("netflix");
      const f = parseFilters(params, "home");
      expect((await queryMovies(db, f, { country: "US", scope: "home", userId: "f" })).items.map((m: { tmdbId: number }) => m.tmdbId)).toEqual([1]);
      expect(await countMovies(db, f, "US", "home", "f")).toBe(1);
      // the owner changing their services changes what the friend sees, at once
      await db.update(userSettings).set({ services: ["hulu"] }).where(eq(userSettings.userId, "o"));
      expect((await open("f", r.view.id))?.ownerServices).toBe("hulu");
    });
    it("an owner with no saved services: 'mine' means any service", async () => {
      const r = await createView(db, "o", { scope: "home", name: "Mine", params: { services: "mine", lang: "all", released: "all", critics: "0", audience: "0", votes: "0" } });
      if (!r.ok) throw new Error();
      await setViewVisibility(db, "o", { id: r.view.id, visibility: "public" });
      const v = await open(null, r.view.id);
      expect(v?.ownerServices).toBe("");
      expect(resolveViewParams(v!.view.params, v!.ownerServices).services).toBeUndefined();
    });
  });
});
