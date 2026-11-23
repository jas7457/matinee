import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

// The actions import the app's `db` and the session helper: swap both for a PGlite database and a settable user.
const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null } }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));

import { blockUserAction, cancelRequestAction, removeFriendAction, respondToRequestAction, searchPeopleAction, sendFriendRequestAction } from "./friend-actions";

const { user, userSettings, friendships, userBlocks, notifications, writeLimits } = schema;

describe("friend server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-friend-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    for (const t of [notifications, friendships, userBlocks, writeLimits, userSettings, user]) await db.delete(t);
    for (const id of ["a", "b", "c"]) {
      await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@x.example` });
      await db.insert(userSettings).values({ userId: id, handle: `${id}_user` });
    }
    as(null);
  });

  it("signed out: every action refuses and changes nothing", async () => {
    const refused = { ok: false, signedIn: false };
    expect(await searchPeopleAction("user")).toMatchObject(refused);
    expect(await sendFriendRequestAction({ handle: "b_user" })).toMatchObject(refused);
    expect(await respondToRequestAction({ handle: "b_user", accept: true })).toMatchObject(refused);
    expect(await cancelRequestAction({ handle: "b_user" })).toMatchObject(refused);
    expect(await removeFriendAction({ handle: "b_user" })).toMatchObject(refused);
    expect(await blockUserAction({ handle: "b_user" })).toMatchObject(refused);
    expect(await db.select().from(friendships)).toHaveLength(0);
    expect(await db.select().from(userBlocks)).toHaveLength(0);
  });

  it("the acting user comes from the session; bad input is a clean error, not a throw", async () => {
    as("a");
    expect(await sendFriendRequestAction({ handle: "b_user", requesterId: "c" })).toMatchObject({ ok: true, state: "outgoing" });
    const [row] = await db.select().from(friendships);
    expect(row.requesterId).toBe("a"); // a smuggled id is ignored
    for (const bad of [null, undefined, 5, {}, { handle: 7 }, { handle: "a b" }, { handle: "x".repeat(99) }]) {
      expect(await sendFriendRequestAction(bad)).toMatchObject({ ok: false, signedIn: true });
    }
    expect(await respondToRequestAction({ handle: "b_user", accept: "yes" })).toMatchObject({ ok: false });
    expect(await searchPeopleAction("a")).toMatchObject({ ok: false, error: "Type at least 2 characters" });
    expect(await sendFriendRequestAction({ handle: "a_user" })).toMatchObject({ ok: false, error: "You can’t add yourself." });
  });

  it("only the addressee can accept; a third person can't", async () => {
    as("a");
    await sendFriendRequestAction({ handle: "b_user" });
    as("c");
    expect(await respondToRequestAction({ handle: "a_user", accept: true })).toMatchObject({ ok: false });
    as("a");
    expect(await respondToRequestAction({ handle: "b_user", accept: true })).toMatchObject({ ok: false });
    as("b");
    expect(await respondToRequestAction({ handle: "a_user", accept: true })).toMatchObject({ ok: true, state: "friends" });
  });

  it("friend requests are rate limited at 20 an hour and the limit comes back as a result", async () => {
    as("a");
    for (let i = 0; i < 20; i++) expect((await sendFriendRequestAction({ handle: "b_user" })).ok).toBe(true);
    expect(await sendFriendRequestAction({ handle: "b_user" })).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/too many/i) });
    expect(await db.select().from(friendships)).toHaveLength(1); // and the repeats were idempotent anyway
  });

  it("search is rate limited at 30 a minute", async () => {
    as("a");
    for (let i = 0; i < 30; i++) expect((await searchPeopleAction("user")).ok).toBe(true);
    expect(await searchPeopleAction("user")).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
  });

  it("search results carry no emails or ids", async () => {
    as("a");
    const r = await searchPeopleAction("user");
    expect(r.ok && r.people.length).toBe(2);
    expect(JSON.stringify(r)).not.toMatch(/@x\.example|"id"/);
  });
});
