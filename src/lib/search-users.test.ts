import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { blockUser, respondToRequest, searchPeople, searchUsers, sendFriendRequest, USER_SEARCH_MAX_OFFSET, USER_SEARCH_PAGE } from "./friends";
import { saveSettings } from "./profile";
import { usersFirst } from "./search";

const { user, userSettings, friendships, userBlocks, notifications, writeLimits, userTitles } = schema;

describe("Matinee users in global search (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-search-users-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
  });

  const NAMES: Record<string, string> = { me: "Mia Searcher", ada: "Ada Lovelace", bob: "Bob Builder", cy: "Cy Lovelace-Young", zed: "Zed Zoom" };
  beforeEach(async () => {
    await db.delete(notifications);
    await db.delete(friendships);
    await db.delete(userBlocks);
    await db.delete(userTitles);
    await db.delete(writeLimits);
    await db.delete(userSettings);
    await db.delete(user);
    for (const [id, name] of Object.entries(NAMES)) {
      await db.insert(user).values({ id, name, email: `${id}@secret.example`, image: `https://img.example/${id}.png` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_h` });
    }
  });
  const handles = async (q: string, me = "me", opts?: { limit?: number; offset?: number }) => (await searchUsers(db, me, q, opts)).users.map((u) => u.handle);

  it("finds by username (handle prefix), first name and last name", async () => {
    expect(await handles("bob_")).toEqual(["bob_h"]); // username
    expect(await handles("@bob_h")).toEqual(["bob_h"]); // leading @
    expect(await handles("ada")).toEqual(["ada_h"]); // first name (and handle prefix)
    expect(await handles("BUILD")).toEqual(["bob_h"]); // last name, case-insensitive
    expect(await handles("love")).toEqual(["ada_h", "cy_h"]); // last name shared, ordered by handle
    expect(await handles("lovelace-young")).toEqual(["cy_h"]); // a hyphenated last name
    expect(await handles("ada lov")).toEqual(["ada_h"]); // first + last
    expect(await handles("uil")).toEqual([]); // not a mid-word match
    expect(await handles("%%")).toEqual([]); // wildcards are literal
  });

  it("a query that is too short or too long finds nobody (no error: the page just shows no users)", async () => {
    expect(await handles("a")).toEqual([]);
    expect(await handles("")).toEqual([]);
    expect(await handles("x".repeat(60))).toEqual([]);
    expect(await handles(42 as unknown as string)).toEqual([]);
  });

  it("leaves the searcher out and people without a handle", async () => {
    expect(await handles("mia")).toEqual([]);
    expect(await handles("searcher", "ada")).toEqual(["me_h"]);
    await db.insert(user).values({ id: "nohandle", name: "Noah Handleless", email: "n@secret.example" });
    await db.insert(userSettings).values({ userId: "nohandle", handle: null });
    expect(await handles("noah")).toEqual([]);
  });

  it("blocking hides people both ways", async () => {
    await blockUser(db, "me", "bob_h"); // I blocked Bob
    expect(await handles("bob")).toEqual([]);
    expect(await handles("mia", "bob")).toEqual([]);
    await blockUser(db, "ada", "me_h"); // Ada blocked me
    expect(await handles("ada")).toEqual([]);
    expect(await handles("mia", "ada")).toEqual([]);
    expect(await handles("love")).toEqual(["cy_h"]); // others are unaffected
    expect((await searchUsers(db, "me", "bob")).total).toBe(0);
  });

  it("privacy settings never expose more than handle, name, image and friend state; no emails or ids", async () => {
    await saveSettings(db, "bob", { shelvesVisibility: "private", friendsVisibility: "private", defaultReviewVisibility: "private" });
    const r = await searchUsers(db, "me", "bob");
    expect(r.users).toHaveLength(1); // like /u/<handle>: any signed-in user can find a profile; settings only hide its content
    expect(Object.keys(r.users[0]).sort()).toEqual(["handle", "image", "name", "state"]);
    expect(JSON.stringify(r)).not.toContain("secret.example");
    expect(JSON.stringify(r)).not.toMatch(/"id"/);
  });

  it("friend state: none / outgoing / incoming / friends", async () => {
    await sendFriendRequest(db, "me", "ada_h"); // I asked Ada
    await sendFriendRequest(db, "bob", "me_h"); // Bob asked me
    await sendFriendRequest(db, "cy", "me_h");
    await respondToRequest(db, "me", "cy_h", true); // Cy and I are friends
    const state: Record<string, string> = {};
    for (const q of ["ada", "bob", "cy", "zed"]) for (const u of (await searchUsers(db, "me", q)).users) state[u.handle] = u.state;
    expect(state).toEqual({ ada_h: "outgoing", bob_h: "incoming", cy_h: "friends", zed_h: "none" });
  });

  it("pages of 10 with a total, no overlap, and hasMore", async () => {
    for (let i = 0; i < 23; i++) {
      const id = `fan${String(i).padStart(2, "0")}`;
      await db.insert(user).values({ id, name: `Fan ${i}`, email: `${id}@secret.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_h` });
    }
    const p1 = await searchUsers(db, "me", "fan");
    expect(USER_SEARCH_PAGE).toBe(10);
    expect(p1.users).toHaveLength(10);
    expect(p1.total).toBe(23);
    expect(p1.hasMore).toBe(true);
    const p2 = await searchUsers(db, "me", "fan", { offset: 10 });
    const p3 = await searchUsers(db, "me", "fan", { offset: 20 });
    expect(p2.users).toHaveLength(10);
    expect(p2.hasMore).toBe(true);
    expect(p3.users).toHaveLength(3);
    expect(p3.hasMore).toBe(false);
    const all = [...p1.users, ...p2.users, ...p3.users].map((u) => u.handle);
    expect(new Set(all).size).toBe(23);
    expect(all).toEqual([...all].sort());
    expect((await searchUsers(db, "me", "fan", { offset: 500 })).users).toEqual([]);
    // Never offers a "next page" the action would refuse (offset ≤ 200).
    expect((await searchUsers(db, "me", "fan", { limit: 10, offset: 195 })).hasMore).toBe(false); // only 23 rows here
    expect(USER_SEARCH_MAX_OFFSET).toBe(200);
  });

  it("the friends page search is unchanged: ≤ 20, and a bad query is an error", async () => {
    for (let i = 0; i < 25; i++) {
      const id = `fan${String(i).padStart(2, "0")}`;
      await db.insert(user).values({ id, name: `Fan ${i}`, email: `${id}@secret.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_h` });
    }
    expect(await searchPeople(db, "me", "fan")).toHaveLength(20);
    await expect(searchPeople(db, "me", "f")).rejects.toThrow();
  });

  it("a leading @ means the users section goes first", () => {
    expect(usersFirst("@bob")).toBe(true);
    expect(usersFirst("bob")).toBe(false);
  });
});
