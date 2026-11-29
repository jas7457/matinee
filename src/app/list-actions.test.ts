import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null }, ensure: vi.fn() }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("@/sync/ondemand", () => ({ ensureMovieBudgeted: (...a: unknown[]) => h.ensure(...a) }));

import {
  addToListAction,
  createListAction,
  createListWithMovieAction,
  deleteListAction,
  duplicateListAction,
  inviteCandidatesAction,
  inviteFriendsAction,
  joinListAction,
  leaveListAction,
  listPickerAction,
  moveItemAction,
  regenerateLinkAction,
  removeFromListAction,
  setNoteAction,
  uninviteFriendAction,
  updateListAction,
} from "./list-actions";
import { WRITE_LIMITS } from "@/lib/rate-limit";

const { user, lists, listItems, writeLimits, movies } = schema;

describe("list server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-list-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    await db.delete(writeLimits);
    await db.delete(lists);
    await db.delete(user);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    await db.insert(movies).values({ tmdbId: 1, title: "One", sortTitle: "one" }).onConflictDoNothing();
    h.ensure.mockReset();
    h.ensure.mockResolvedValue("ok");
    as(null);
  });

  it("signed out: every action refuses (signedIn: false) and changes nothing", async () => {
    const refused = { ok: false, signedIn: false };
    const slug = "abcdefghij";
    expect(await createListAction({ name: "x" })).toMatchObject(refused);
    expect(await updateListAction({ slug, name: "x" })).toMatchObject(refused);
    expect(await deleteListAction({ slug })).toMatchObject(refused);
    expect(await regenerateLinkAction({ slug })).toMatchObject(refused);
    expect(await joinListAction({ slug, token: "t".repeat(24) })).toMatchObject(refused);
    expect(await addToListAction({ slug, tmdbIds: [1] })).toMatchObject(refused);
    expect(await createListWithMovieAction({ name: "x", tmdbId: 1 })).toMatchObject(refused);
    expect(await removeFromListAction({ slug, tmdbId: 1 })).toMatchObject(refused);
    expect(await setNoteAction({ slug, tmdbId: 1, note: "x" })).toMatchObject(refused);
    expect(await moveItemAction({ slug, tmdbId: 1, to: 0 })).toMatchObject(refused);
    expect(await duplicateListAction({ slug })).toMatchObject(refused);
    expect(await listPickerAction({ tmdbId: 1 })).toMatchObject(refused);
    expect(await leaveListAction({ slug })).toMatchObject(refused);
    expect(await inviteFriendsAction({ slug, handles: ["a_user"] })).toMatchObject(refused);
    expect(await uninviteFriendAction({ slug, handle: "a_user" })).toMatchObject(refused);
    expect(await inviteCandidatesAction({ slug })).toMatchObject(refused);
    expect(await db.select().from(lists)).toHaveLength(0);
    expect(h.ensure).not.toHaveBeenCalled();
  });

  it("the owner comes from the session: a smuggled ownerId / userId is ignored", async () => {
    as("a");
    const r = await createListAction({ name: "Mine", ownerId: "b", userId: "b" });
    expect(r).toMatchObject({ ok: true });
    const [row] = await db.select().from(lists);
    expect(row.ownerId).toBe("a");
  });

  it("someone else's list can't be changed, deleted or have movies added; bad input is a clean error", async () => {
    as("a");
    const { slug } = (await createListAction({ name: "Private" })) as { slug: string };
    await addToListAction({ slug, tmdbIds: [1] });
    as("b");
    expect(await addToListAction({ slug, tmdbIds: [1] })).toMatchObject({ ok: false, signedIn: true });
    expect(await updateListAction({ slug, name: "Hacked" })).toMatchObject({ ok: false });
    expect(await removeFromListAction({ slug, tmdbId: 1 })).toMatchObject({ ok: false });
    expect(await moveItemAction({ slug, tmdbId: 1, to: 0 })).toMatchObject({ ok: false });
    expect(await regenerateLinkAction({ slug })).toMatchObject({ ok: false });
    expect(await deleteListAction({ slug })).toMatchObject({ ok: false, signedIn: true }); // scoped to the owner in SQL: deletes nothing, and says so
    const [row] = await db.select().from(lists);
    expect(row.name).toBe("Private");
    expect((await db.select().from(listItems)).length).toBe(1);
    as("a");
    expect(await createListAction({ name: "" })).toMatchObject({ ok: false, error: "Give the list a name" });
    expect(await createListAction({ name: "ok", visibility: "everyone" })).toMatchObject({ ok: false });
    expect(await addToListAction({ slug: "nope", tmdbIds: [1] })).toMatchObject({ ok: false });
  });

  it("delete is owner only for every kind of list; the owner's delete removes it, and the id of the owner is never taken from the input", async () => {
    as("a");
    for (const visibility of ["private", "invited", "link", "friends", "public"]) await createListAction({ name: visibility, visibility, ranked: visibility === "friends", collaborative: visibility === "link" });
    expect(await db.select().from(lists)).toHaveLength(5);
    const rows = await db.select().from(lists);
    as("b");
    for (const r of rows) {
      expect(await deleteListAction({ slug: r.slug, ownerId: "b" })).toMatchObject({ ok: false });
      expect(await leaveListAction({ slug: r.slug })).toMatchObject({ ok: true }); // not a member: nothing happens
    }
    expect(await db.select().from(lists)).toHaveLength(5);
    expect(await deleteListAction({ slug: "nope" })).toMatchObject({ ok: false });
    as("a");
    for (const r of rows) expect(await deleteListAction({ slug: r.slug })).toMatchObject({ ok: true });
    expect(await db.select().from(lists)).toHaveLength(0);
  });

  it("inviting is owner only, validated, and answered the same for a list you can't see", async () => {
    as("a");
    const { slug } = (await createListAction({ name: "Club", visibility: "invited" })) as { slug: string };
    as("b");
    expect(await inviteFriendsAction({ slug, handles: ["b_user"] })).toMatchObject({ ok: false, signedIn: true });
    expect(await inviteCandidatesAction({ slug })).toMatchObject({ ok: false });
    expect(await uninviteFriendAction({ slug, handle: "b_user" })).toMatchObject({ ok: false });
    as("a");
    expect(await inviteFriendsAction({ slug, handles: [] })).toMatchObject({ ok: false });
    expect(await inviteFriendsAction({ slug, handles: ["not a handle"] })).toMatchObject({ ok: false });
    expect(await inviteFriendsAction({ slug, handles: ["b_user"] })).toMatchObject({ ok: true, invited: 0 }); // not a friend: skipped
    expect(await inviteCandidatesAction({ slug })).toMatchObject({ ok: true, friends: [] });
  });

  it("adding a movie not in our database goes through the on-demand fetch; its refusals reach the user", async () => {
    as("a");
    const { slug } = (await createListAction({ name: "L" })) as { slug: string };
    h.ensure.mockImplementation(async (_db: unknown, id: number) => {
      if (id === 5) return "budget";
      if (id === 6) return "missing";
      await db.insert(movies).values({ tmdbId: id, title: `T${id}`, sortTitle: `t${id}` }).onConflictDoNothing();
      return "ok";
    });
    expect(await addToListAction({ slug, tmdbIds: [42] })).toMatchObject({ ok: true, added: 1 });
    expect(h.ensure).toHaveBeenCalledWith(db, 42);
    expect(await addToListAction({ slug, tmdbIds: [5] })).toMatchObject({ ok: false, error: expect.stringContaining("lot of new movies") });
    expect(await addToListAction({ slug, tmdbIds: [6] })).toMatchObject({ ok: false, error: expect.stringContaining("couldn’t find") });
  });

  it("'New list…' from the picker creates a private list holding the movie; if the add fails nothing is left behind", async () => {
    as("a");
    const r = await createListWithMovieAction({ name: "Fresh", tmdbId: 1 });
    expect(r).toMatchObject({ ok: true });
    expect(await db.select().from(listItems)).toHaveLength(1);
    const [row] = await db.select().from(lists).where(eq(lists.name, "Fresh"));
    expect(row.visibility).toBe("private");
    h.ensure.mockResolvedValue("missing");
    expect(await createListWithMovieAction({ name: "Broken", tmdbId: 777 })).toMatchObject({ ok: false });
    expect(await db.select().from(lists).where(eq(lists.name, "Broken"))).toHaveLength(0);
    const picker = (await listPickerAction({ tmdbId: 1 })) as { ok: true; lists: { name: string; has: boolean }[] };
    expect(picker.lists.map((l) => [l.name, l.has])).toEqual([["Fresh", true]]);
  });

  it("join through the action: token required, regenerated token refused", async () => {
    as("a");
    const { slug } = (await createListAction({ name: "Club", collaborative: true, visibility: "link" })) as { slug: string };
    const [row] = await db.select().from(lists);
    as("b");
    expect(await joinListAction({ slug, token: "x".repeat(24) })).toMatchObject({ ok: false });
    expect(await joinListAction({ slug, token: row.shareToken })).toMatchObject({ ok: true, joined: true });
    as("a");
    const { token } = (await regenerateLinkAction({ slug })) as { token: string };
    expect(token).not.toBe(row.shareToken);
  });

  it("rate limited per user (lists bucket)", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.lists; i++) await listPickerAction({ tmdbId: 1 });
    const r = await listPickerAction({ tmdbId: 1 });
    expect(r).toMatchObject({ ok: false, signedIn: true, error: expect.stringContaining("Too many") });
    as("b");
    expect(await listPickerAction({ tmdbId: 1 })).toMatchObject({ ok: true });
  });
});
