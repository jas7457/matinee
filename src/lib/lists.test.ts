import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZodError } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import {
  addItems,
  createList,
  deleteList,
  duplicateList,
  getListEntries,
  getListView,
  joinList,
  leaveList,
  ListError,
  listsWithMovie,
  moveItem,
  myLists,
  newSlug,
  newToken,
  pickerLists,
  profileLists,
  regenerateToken,
  removeCollaborator,
  removeItem,
  setNote,
  tokenMatches,
  updateList,
  type EnsureMovie,
} from "./lists";
import { LIST_LIMITS, SLUG_RE } from "./list-validation";
import { listNotifications } from "./notifications";
import { blockUser } from "./friends";

const { movies, user, userSettings, friendships, userBlocks, notifications, lists, listItems, listCollaborators } = schema;

describe("lists (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-lists-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
  });

  // o = owner, c = collaborator-to-be, f = owner's friend, s = stranger, x = blocked by owner
  const IDS = ["o", "c", "f", "s", "x"];
  const ok: EnsureMovie = async () => "ok";
  const T = { minCritics: 20, minAudience: 500, minVotes: 1000 };
  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(friendships);
    await db.delete(userBlocks);
    await db.delete(lists); // cascades items and collaborators
    await db.delete(userSettings);
    await db.delete(user);
    for (const id of IDS) {
      await db.insert(user).values({ id, name: `User ${id.toUpperCase()}`, email: `${id}@secret.example`, image: null });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    await db.insert(friendships).values({ requesterId: "o", addresseeId: "f", status: "accepted" });
    await db.insert(movies).values([1, 2, 3, 4, 5].map((n) => ({ tmdbId: n, title: `Movie ${n}`, sortTitle: `movie ${n}`, runtime: 90 + n }))).onConflictDoNothing();
  });

  async function mk(over: Record<string, unknown> = {}, owner = "o") {
    const { slug } = await createList(db, owner, { name: "Movie night", ...over });
    const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
    return { slug, token: row.shareToken as string };
  }
  const add = (u: string, slug: string, ids: number[], token?: string, ensure = ok) => addItems(db, u, { slug, tmdbIds: ids, token }, ensure);
  const view = (u: string | null, slug: string, token?: string) => getListView(db, u, slug, token);

  describe("ids", () => {
    it("slugs are 10 base32 chars, tokens are long and compared exactly", () => {
      for (let i = 0; i < 50; i++) expect(newSlug()).toMatch(SLUG_RE);
      expect(newToken().length).toBeGreaterThanOrEqual(22);
      expect(newToken()).not.toBe(newToken());
      expect(tokenMatches("abcdefghijklmnopqrstuv", "abcdefghijklmnopqrstuv")).toBe(true);
      expect(tokenMatches("abcdefghijklmnopqrstuv", "abcdefghijklmnopqrstuw")).toBe(false);
      expect(tokenMatches("abcdefghijklmnopqrstuv", "abc")).toBe(false);
      expect(tokenMatches("abcdefghijklmnopqrstuv", undefined)).toBe(false);
      expect(tokenMatches("abcdefghijklmnopqrstuv", "")).toBe(false);
    });
    it("slug and token differ, and a new list is private, not collaborative, unranked", async () => {
      const { slug, token } = await mk();
      expect(slug).not.toBe(token);
      const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
      expect(row).toMatchObject({ visibility: "private", collaborative: false, ranked: false, coverMovieId: null, description: "" });
    });
  });

  describe("validation and cleaning", () => {
    it("trims, normalizes, strips control / bidi characters; plain text only", async () => {
      const { slug } = await createList(db, "o", { name: "  Date \u202E night\u0000 \n ", description: "line1\r\n\r\n\r\n\r\nline2\u200B" });
      const [row] = await db.select().from(lists).where(eq(lists.slug, slug));
      expect(row.name).toBe("Date night");
      expect(row.description).toBe("line1\n\nline2");
    });
    it("rejects empty / long names and descriptions, bad enums, with a ZodError and stores nothing", async () => {
      for (const bad of [
        { name: "   " },
        { name: "x".repeat(81) },
        { name: "ok", description: "x".repeat(1001) },
        { name: "ok", visibility: "everyone" },
        { name: "ok", ranked: "yes" },
        { name: 5 },
        null,
        "nope",
      ]) await expect(createList(db, "o", bad)).rejects.toBeInstanceOf(ZodError);
      expect(await db.select().from(lists)).toHaveLength(0);
    });
    it("XSS payloads are stored as text and render escaped", async () => {
      const evil = `<script>alert(1)</script><img src=x onerror=alert(1)>`;
      const { slug } = await createList(db, "o", { name: evil, description: evil });
      await add("o", slug, [1]);
      await setNote(db, "o", { slug, tmdbId: 1, note: evil });
      const v = (await view("o", slug))!;
      const [item] = await db.select().from(listItems);
      expect(v.list.name).toBe(evil);
      expect(item.note).toBe(evil);
      const html = renderToStaticMarkup(createElement("div", null, createElement("h1", null, v.list.name), createElement("p", null, v.list.description), createElement("p", null, item.note)));
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;script&gt;");
    });
    it("slugs and tokens from the client are validated: junk is just 'not found' / refused", async () => {
      expect(await view("o", "nope")).toBeNull();
      expect(await view("o", "x".repeat(10))).toBeNull();
      expect(await view("o", "'; drop table lists;--")).toBeNull();
      await expect(joinList(db, "s", { slug: "abcdefghij", token: "short" })).rejects.toBeInstanceOf(ZodError);
      await expect(addItems(db, "o", { slug: "abcdefghij", tmdbIds: [] }, ok)).rejects.toBeInstanceOf(ZodError);
      await expect(addItems(db, "o", { slug: "abcdefghij", tmdbIds: [-1] }, ok)).rejects.toBeInstanceOf(ZodError);
    });
    it("the database itself refuses a bad visibility or name length", async () => {
      const row = { slug: "abcdefghij", ownerId: "o", shareToken: "t".repeat(22) };
      await expect(db.insert(lists).values({ ...row, name: "A", visibility: "world" })).rejects.toThrow();
      await expect(db.insert(lists).values({ ...row, name: "" })).rejects.toThrow();
      await expect(db.insert(lists).values({ ...row, name: "x".repeat(81) })).rejects.toThrow();
    });
  });

  describe("limits", () => {
    it("100 lists per user (others unaffected)", async () => {
      const rows = Array.from({ length: LIST_LIMITS.listsPerUser }, (_, i) => ({ slug: `l${i}`.padEnd(10, "z"), ownerId: "o", name: `L${i}`, shareToken: `tok${i}`.padEnd(22, "x") }));
      await db.insert(lists).values(rows);
      await expect(createList(db, "o", { name: "one too many" })).rejects.toThrow(/up to 100 lists/);
      await expect(createList(db, "s", { name: "fine" })).resolves.toBeTruthy();
    });
    it("1,000 movies per list; re-adding an existing movie doesn't count", async () => {
      const { slug } = await mk();
      const [{ id }] = await db.select({ id: lists.id }).from(lists).where(eq(lists.slug, slug));
      await db.insert(movies).values(Array.from({ length: 1000 }, (_, i) => ({ tmdbId: 1000 + i, title: `B${i}`, sortTitle: `b${i}` }))).onConflictDoNothing();
      await db.insert(listItems).values(Array.from({ length: 1000 }, (_, i) => ({ listId: id, tmdbId: 1000 + i, position: i, addedBy: "o" })));
      await expect(add("o", slug, [1])).rejects.toThrow(/up to 1000 movies/);
      await expect(add("o", slug, [1000])).resolves.toMatchObject({ added: 0, total: 1000 });
    });
    it("50 collaborators per list", async () => {
      const { slug, token } = await mk({ collaborative: true });
      const [{ id }] = await db.select({ id: lists.id }).from(lists).where(eq(lists.slug, slug));
      const ids = Array.from({ length: LIST_LIMITS.collaborators }, (_, i) => `u${i}`);
      await db.insert(user).values(ids.map((u) => ({ id: u, name: u, email: `${u}@x.example` })));
      await db.insert(listCollaborators).values(ids.map((u) => ({ listId: id, userId: u })));
      await expect(joinList(db, "s", { slug, token })).rejects.toThrow(/as many collaborators/);
    });
  });

  describe("visibility: reading a list", () => {
    it("private: owner and collaborators only; a stranger can't tell it exists", async () => {
      const { slug, token } = await mk();
      expect(await view("o", slug)).not.toBeNull();
      expect(await view("f", slug)).toBeNull();
      expect(await view("s", slug)).toBeNull();
      expect(await view(null, slug)).toBeNull();
      expect(await view("s", slug, token)).toBeNull(); // the token alone opens nothing on a private, non-collaborative list
    });
    it("link: anyone with the current token; signed out too; never without it", async () => {
      const { slug, token } = await mk({ visibility: "link" });
      expect(await view(null, slug, token)).not.toBeNull();
      expect(await view("s", slug, token)).not.toBeNull();
      expect(await view(null, slug)).toBeNull();
      expect(await view("s", slug, "x".repeat(24))).toBeNull();
      expect(await view("f", slug)).toBeNull(); // not even friends without the link
    });
    it("friends: the owner's friends (signed in); strangers and signed-out visitors can't", async () => {
      const { slug } = await mk({ visibility: "friends" });
      expect(await view("f", slug)).not.toBeNull();
      expect(await view("s", slug)).toBeNull();
      expect(await view(null, slug)).toBeNull();
    });
    it("public: anyone, signed out too", async () => {
      const { slug } = await mk({ visibility: "public" });
      for (const u of ["o", "f", "s", null]) expect(await view(u, slug), String(u)).not.toBeNull();
    });
    it("blocked either way: no view, even for a collaborator or with the link; unblocked restores", async () => {
      const { slug, token } = await mk({ visibility: "public", collaborative: true });
      await joinList(db, "x", { slug, token });
      expect(await view("x", slug)).not.toBeNull();
      await blockUser(db, "o", "x_user");
      expect(await view("x", slug, token)).toBeNull();
      expect(await myLists(db, "x")).toHaveLength(0);
      await expect(add("x", slug, [1])).rejects.toBeInstanceOf(ListError);
      await expect(joinList(db, "x", { slug, token })).rejects.toBeInstanceOf(ListError);
      // the other direction: x blocks o
      await db.delete(userBlocks);
      await db.insert(userBlocks).values({ blockerId: "s", blockedId: "o" });
      expect(await view("s", slug)).toBeNull();
    });
    it("shows people by name and handle only: no ids or emails anywhere in the view", async () => {
      const { slug, token } = await mk({ visibility: "public", collaborative: true });
      await joinList(db, "c", { slug, token });
      const v = (await view("s", slug))!;
      const json = JSON.stringify(v);
      expect(json).not.toContain("secret.example");
      expect(v.owner).toEqual({ handle: "o_user", name: "User O", image: null });
      expect(v.collaborators).toEqual([{ handle: "c_user", name: "User C", image: null }]);
      expect(v.shareToken).toBeNull(); // a plain viewer never sees the token
      expect((await view("o", slug))!.shareToken).toBe(token);
    });
  });

  describe("collaboration: join flow", () => {
    it("needs a collaborative list, the current token and a signed-in user; then they can add", async () => {
      const closed = await mk({ visibility: "link" });
      await expect(joinList(db, "s", { slug: closed.slug, token: closed.token })).rejects.toThrow(/doesn’t work/);
      const { slug, token } = await mk({ visibility: "link", collaborative: true });
      await expect(joinList(db, "s", { slug, token: "x".repeat(24) })).rejects.toThrow(/doesn’t work/);
      await expect(add("s", slug, [1])).rejects.toBeInstanceOf(ListError); // a viewer can't add before joining
      await expect(add("s", slug, [1], token)).rejects.toThrow(/Join the list/); // the link alone doesn't either
      expect(await joinList(db, "s", { slug, token })).toEqual({ slug, joined: true });
      expect(await joinList(db, "s", { slug, token })).toEqual({ slug, joined: false }); // idempotent
      await expect(add("s", slug, [1, 2])).resolves.toMatchObject({ added: 2 });
      expect((await myLists(db, "s")).map((l) => [l.slug, l.role])).toEqual([[slug, "collaborator"]]);
    });
    it("regenerating the link blocks new joins and old-link viewers; existing collaborators stay", async () => {
      const { slug, token } = await mk({ visibility: "link", collaborative: true });
      await joinList(db, "c", { slug, token });
      const { token: fresh } = await regenerateToken(db, "o", { slug });
      expect(fresh).not.toBe(token);
      await expect(joinList(db, "s", { slug, token })).rejects.toThrow(/doesn’t work/);
      expect(await view(null, slug, token)).toBeNull();
      expect(await view("c", slug)).not.toBeNull(); // the collaborator doesn't need it
      await expect(add("c", slug, [3])).resolves.toMatchObject({ added: 1 });
      expect(await joinList(db, "s", { slug, token: fresh })).toMatchObject({ joined: true });
    });
    it("only the owner regenerates, edits, deletes, removes collaborators", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await expect(regenerateToken(db, "c", { slug })).rejects.toBeInstanceOf(ListError);
      await expect(updateList(db, "c", { slug, name: "Mine now" })).rejects.toThrow(/Only the owner/);
      await expect(updateList(db, "s", { slug, name: "x" })).rejects.toThrow(/doesn’t exist/); // stranger: not even told it exists
      await expect(removeCollaborator(db, "c", { slug, handle: "c_user" })).rejects.toBeInstanceOf(ListError);
      await expect(deleteList(db, "c", { slug })).rejects.toBeInstanceOf(ListError);
      await expect(deleteList(db, "s", { slug })).rejects.toBeInstanceOf(ListError);
      expect(await db.select().from(lists)).toHaveLength(1);
      await removeCollaborator(db, "o", { slug, handle: "@C_user" });
      expect(await view("c", slug)).toBeNull();
    });
    it("a collaborator can leave; the owner is told when someone joins (once)", async () => {
      const { slug, token } = await mk({ collaborative: true, visibility: "link" });
      await joinList(db, "c", { slug, token });
      await leaveList(db, "c", { slug });
      expect((await view("c", slug))).toBeNull();
      await joinList(db, "c", { slug, token });
      const n = await listNotifications(db, "o");
      expect(n).toHaveLength(1);
      expect(n[0]).toMatchObject({ type: "list_joined", actor: { handle: "c_user", name: "User C" }, list: { slug, name: "Movie night" } });
      expect(await listNotifications(db, "c")).toHaveLength(0);
    });
    it("blocked users can't join", async () => {
      const { slug, token } = await mk({ collaborative: true, visibility: "link" });
      await blockUser(db, "o", "x_user");
      await expect(joinList(db, "x", { slug, token })).rejects.toBeInstanceOf(ListError);
    });
  });

  describe("items", () => {
    it("owner adds in order; duplicates are ignored; positions append", async () => {
      const { slug } = await mk();
      expect(await add("o", slug, [3, 1, 3])).toEqual({ added: 2, total: 2 });
      expect(await add("o", slug, [1, 2])).toEqual({ added: 1, total: 3 });
      const entries = await getListEntries(db, slug, "o", T, "US");
      expect(entries.map((e) => e.tmdbId)).toEqual([3, 1, 2]);
      expect(entries.every((e) => e.mine)).toBe(true);
    });
    it("collaborators remove only what THEY added; the owner removes anything; notes follow the same rule", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await add("o", slug, [1]);
      await add("c", slug, [2]);
      await expect(removeItem(db, "c", { slug, tmdbId: 1 })).rejects.toThrow(/only remove movies you added/);
      await expect(setNote(db, "c", { slug, tmdbId: 1, note: "mine?" })).rejects.toThrow(/only edit notes/);
      await expect(setNote(db, "c", { slug, tmdbId: 2, note: "great" })).resolves.toEqual({ note: "great" });
      await expect(removeItem(db, "s", { slug, tmdbId: 2 })).rejects.toBeInstanceOf(ListError);
      await removeItem(db, "c", { slug, tmdbId: 2 });
      await add("c", slug, [3]);
      await removeItem(db, "o", { slug, tmdbId: 3 }); // owner removes the collaborator's
      await removeItem(db, "o", { slug, tmdbId: 3 }); // idempotent
      expect((await getListEntries(db, slug, "o", T, "US")).map((e) => e.tmdbId)).toEqual([1]);
    });
    it("the owner can edit any note; empty clears it; notes are cleaned and limited to 500", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await add("c", slug, [1]);
      await expect(setNote(db, "o", { slug, tmdbId: 1, note: "  hi \u202E there  " })).resolves.toEqual({ note: "hi  there" });
      await expect(setNote(db, "o", { slug, tmdbId: 1, note: "" })).resolves.toEqual({ note: null });
      await expect(setNote(db, "o", { slug, tmdbId: 1, note: "x".repeat(501) })).rejects.toBeInstanceOf(ZodError);
      await expect(setNote(db, "o", { slug, tmdbId: 4, note: "x" })).rejects.toThrow(/isn’t on the list/);
    });
    it("a movie added by a deleted user stays; only the owner can remove it", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await add("c", slug, [1]);
      await db.delete(user).where(eq(user.id, "c"));
      const [row] = await db.select().from(listItems);
      expect(row.addedBy).toBeNull();
      await removeItem(db, "o", { slug, tmdbId: 1 });
      expect(await db.select().from(listItems)).toHaveLength(0);
    });
    it("shows who added each movie (collaborative lists)", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await add("c", slug, [1]);
      const [e] = await getListEntries(db, slug, "o", T, "US");
      expect(e.addedBy).toEqual({ handle: "c_user", name: "User C", image: null });
      expect(e.mine).toBe(false);
    });
  });

  describe("on-demand add of a movie not in our database", () => {
    it("fetches it first (ensure), then lists it; unknown ids and an exhausted budget are refused cleanly and write nothing", async () => {
      const { slug } = await mk();
      const fetched: number[] = [];
      const ensure: EnsureMovie = async (id) => {
        fetched.push(id);
        if (id === 999) return "missing";
        if (id === 998) return "budget";
        await db.insert(movies).values({ tmdbId: id, title: `New ${id}`, sortTitle: `new ${id}` }).onConflictDoNothing();
        return "ok";
      };
      await expect(add("o", slug, [777], undefined, ensure)).resolves.toMatchObject({ added: 1 });
      expect(fetched).toEqual([777]);
      expect((await getListEntries(db, slug, "o", T, "US")).map((e) => e.movie.title)).toEqual(["New 777"]); // not listed in our catalog, still shown (includeUnlisted)
      await expect(add("o", slug, [1, 999], undefined, ensure)).rejects.toThrow(/couldn’t find/);
      await expect(add("o", slug, [998], undefined, ensure)).rejects.toThrow(/lot of new movies/);
      expect(await db.select().from(listItems)).toHaveLength(1);
    });
    it("refuses adult titles and rows that never appeared", async () => {
      const { slug } = await mk();
      await db.insert(movies).values({ tmdbId: 600, title: "Adult", sortTitle: "adult", adult: true });
      await expect(add("o", slug, [600])).rejects.toThrow(/couldn’t find/);
      await expect(add("o", slug, [601])).rejects.toThrow(/couldn’t find/); // ensure said ok but there is no row
    });
    it("a signed-out / unauthorized caller never reaches the fetch", async () => {
      const { slug } = await mk();
      let calls = 0;
      await expect(addItems(db, "s", { slug, tmdbIds: [1] }, async () => (calls++, "ok"))).rejects.toBeInstanceOf(ListError);
      expect(calls).toBe(0);
    });
  });

  describe("ranking / reorder", () => {
    it("moves one movie, renumbers 0..n-1, owner only", async () => {
      const { slug, token } = await mk({ ranked: true, collaborative: true });
      await joinList(db, "c", { slug, token });
      await add("o", slug, [1, 2, 3, 4, 5]);
      const order = async () => (await getListEntries(db, slug, "o", T, "US")).map((e) => e.tmdbId);
      await moveItem(db, "o", { slug, tmdbId: 5, to: 0 });
      expect(await order()).toEqual([5, 1, 2, 3, 4]);
      await moveItem(db, "o", { slug, tmdbId: 5, to: 2 });
      expect(await order()).toEqual([1, 2, 5, 3, 4]);
      await moveItem(db, "o", { slug, tmdbId: 1, to: 99 }); // clamped to the end
      expect(await order()).toEqual([2, 5, 3, 4, 1]);
      expect((await db.select({ p: listItems.position }).from(listItems).orderBy(listItems.position)).map((r: { p: number }) => r.p)).toEqual([0, 1, 2, 3, 4]);
      await expect(moveItem(db, "c", { slug, tmdbId: 1, to: 0 })).rejects.toThrow(/Only the owner/);
      await expect(moveItem(db, "s", { slug, tmdbId: 1, to: 0 })).rejects.toBeInstanceOf(ListError);
      await expect(moveItem(db, "o", { slug, tmdbId: 1, to: -1 })).rejects.toBeInstanceOf(ZodError);
      await expect(moveItem(db, "o", { slug, tmdbId: 4242, to: 0 })).rejects.toThrow(/isn’t on the list/);
    });
    it("a new movie goes to the end after reordering and removals", async () => {
      const { slug } = await mk({ ranked: true });
      await add("o", slug, [1, 2, 3]);
      await moveItem(db, "o", { slug, tmdbId: 3, to: 0 });
      await removeItem(db, "o", { slug, tmdbId: 2 });
      await add("o", slug, [4]);
      expect((await getListEntries(db, slug, "o", T, "US")).map((e) => e.tmdbId)).toEqual([3, 1, 4]);
    });
  });

  describe("details, cover, delete, duplicate", () => {
    it("owner edits fields; the cover must be a movie on the list and resets when that movie is removed", async () => {
      const { slug } = await mk();
      await add("o", slug, [1, 2]);
      const r = await updateList(db, "o", { slug, name: "New name", ranked: true, visibility: "friends", collaborative: true, description: "d" });
      expect(r).toMatchObject({ name: "New name", ranked: true, visibility: "friends", collaborative: true, description: "d" });
      await expect(updateList(db, "o", { slug, coverMovieId: 5 })).rejects.toThrow(/cover has to be/);
      await expect(updateList(db, "o", { slug, coverMovieId: 2 })).resolves.toMatchObject({ coverMovieId: 2 });
      await removeItem(db, "o", { slug, tmdbId: 2 });
      expect((await view("o", slug))!.list.coverMovieId).toBeNull();
      await expect(updateList(db, "o", { slug, coverMovieId: null })).resolves.toMatchObject({ coverMovieId: null });
    });
    it("deleting a list removes its items and collaborators", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await add("o", slug, [1]);
      await deleteList(db, "o", { slug });
      expect(await db.select().from(listItems)).toHaveLength(0);
      expect(await db.select().from(listCollaborators)).toHaveLength(0);
    });
    it("duplicate: a private copy for the viewer, items in order with notes; not allowed without view rights", async () => {
      const { slug } = await mk({ visibility: "public", ranked: true, description: "d" });
      await add("o", slug, [3, 1, 2]);
      await setNote(db, "o", { slug, tmdbId: 1, note: "n" });
      const copy = await duplicateList(db, "s", { slug });
      const v = (await view("s", copy.slug))!;
      expect(v.list).toMatchObject({ name: "Copy of Movie night", visibility: "private", collaborative: false, ranked: true, description: "d" });
      expect(v.access.role).toBe("owner");
      const entries = await getListEntries(db, copy.slug, "s", T, "US");
      expect(entries.map((e) => [e.tmdbId, e.note])).toEqual([[3, null], [1, "n"], [2, null]]);
      expect(entries.every((e) => e.mine)).toBe(true);
      const priv = await mk();
      await expect(duplicateList(db, "s", { slug: priv.slug })).rejects.toBeInstanceOf(ListError);
      await expect(duplicateList(db, "s", { slug: priv.slug, token: priv.token })).rejects.toBeInstanceOf(ListError);
      const link = await mk({ visibility: "link" });
      await expect(duplicateList(db, "s", { slug: link.slug, token: link.token })).resolves.toBeTruthy();
    });
  });

  describe("listings: profile, movie page, picker", () => {
    it("profile Lists: owner sees all, friends friends+public, others public; link and private never listed for others", async () => {
      for (const visibility of ["private", "link", "friends", "public"]) await createList(db, "o", { name: visibility, visibility });
      const names = async (rel: "self" | "friend" | "none") => (await profileLists(db, "o", rel)).map((l) => l.name).sort();
      expect(await names("self")).toEqual(["friends", "link", "private", "public"]);
      expect(await names("friend")).toEqual(["friends", "public"]);
      expect(await names("none")).toEqual(["public"]);
    });
    it("Lists with this movie: own, collaborating, friends' friends-visible and public; never others' private / link; signed-out sees public only", async () => {
      const mkAdd = async (owner: string, vis: string, name: string) => {
        const { slug } = await createList(db, owner, { name, visibility: vis });
        await add(owner, slug, [1]);
        return slug;
      };
      await mkAdd("o", "private", "o-private");
      await mkAdd("o", "link", "o-link");
      await mkAdd("o", "friends", "o-friends");
      await mkAdd("o", "public", "o-public");
      await mkAdd("s", "private", "s-private");
      const collab = await createList(db, "o", { name: "o-collab", visibility: "private", collaborative: true });
      await add("o", collab.slug, [1]);
      const names = async (u: string | null) => (await listsWithMovie(db, u, 1)).map((l) => l.name).sort();
      expect(await names("o")).toEqual(["o-collab", "o-friends", "o-link", "o-private", "o-public"]);
      expect(await names("f")).toEqual(["o-friends", "o-public"]);
      expect(await names("s")).toEqual(["o-friends", "o-public"].slice(1).concat("s-private").sort());
      expect(await names(null)).toEqual(["o-public"]);
      const [, token] = [0, (await db.select().from(lists).where(eq(lists.slug, collab.slug)))[0].shareToken];
      await joinList(db, "c", { slug: collab.slug, token });
      expect(await names("c")).toEqual(["o-collab", "o-public"]);
      await blockUser(db, "o", "c_user");
      expect(await names("c")).toEqual([]);
    });
    it("the picker lists my lists and ones I collaborate on, flagging those that hold the movie", async () => {
      const a = await mk({ name: "A" });
      const { slug: b, token } = await mk({ name: "B", collaborative: true });
      await add("o", a.slug, [1]);
      await joinList(db, "c", { slug: b, token });
      const mineC = await createList(db, "c", { name: "C's" });
      await add("c", b, [1]);
      const picked = await pickerLists(db, "c", 1);
      expect(picked.map((p) => [p.name, p.role, p.has]).sort()).toEqual([["B", "collaborator", true], ["C's", "owner", false]]);
      void mineC;
      expect((await pickerLists(db, "o", 1)).map((p) => [p.name, p.has]).sort()).toEqual([["A", true], ["B", true]]);
      expect(await pickerLists(db, "s", 1)).toEqual([]);
    });
  });

  describe("notifications for adds", () => {
    it("the owner gets at most one 'added' notification per list per hour (the count grows); own adds notify nobody", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await addItems(db, "o", { slug, tmdbIds: [5] }, ok);
      const t0 = new Date("2026-01-01T10:00:00Z");
      await addItems(db, "c", { slug, tmdbIds: [1] }, ok, t0);
      await addItems(db, "c", { slug, tmdbIds: [2, 3] }, ok, new Date(t0.getTime() + 20 * 60_000));
      let n = (await listNotifications(db, "o")).filter((x) => x.type === "list_items_added");
      expect(n).toHaveLength(1);
      expect(n[0]).toMatchObject({ count: 3, list: { name: "Movie night" } });
      await addItems(db, "c", { slug, tmdbIds: [4] }, ok, new Date(t0.getTime() + 90 * 60_000));
      n = (await listNotifications(db, "o")).filter((x) => x.type === "list_items_added");
      expect(n).toHaveLength(2);
      expect(await listNotifications(db, "c")).toHaveLength(0);
    });
    it("a deleted list's notifications drop out", async () => {
      const { slug, token } = await mk({ collaborative: true });
      await joinList(db, "c", { slug, token });
      await deleteList(db, "o", { slug });
      expect(await listNotifications(db, "o")).toHaveLength(0);
    });
  });
});
