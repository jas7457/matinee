import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";

const h = vi.hoisted(() => ({ db: null as unknown, session: null as null | { id: string; name: string; email: string; image: null } }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));
vi.mock("@/lib/user-prefs", () => ({ getDefaults: async () => ({ prefs: {}, user: h.session }) }));

import { deleteViewAction, markViewSeenAction, moveViewAction, inviteViewFriendsAction, pinViewAction, renameViewAction, saveViewAction, setViewVisibilityAction, uninviteViewFriendAction, updateViewAction, viewInviteCandidatesAction, viewInviteesAction } from "./view-actions";
import { WRITE_LIMITS } from "@/lib/rate-limit";

const { user, savedViews, writeLimits, lists, movies } = schema;

describe("saved view server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-view-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    await db.delete(writeLimits);
    await db.delete(movies);
    await db.delete(user);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    as(null);
  });
  const input = { scope: "home", name: "Netflix 80%+", params: { services: "netflix", rt: "80" } };

  it("signed out: every action refuses and changes nothing", async () => {
    const refused = { ok: false, signedIn: false };
    expect(await saveViewAction(input)).toMatchObject(refused);
    expect(await renameViewAction({ id: crypto.randomUUID(), name: "x" })).toMatchObject(refused);
    expect(await updateViewAction({ id: crypto.randomUUID(), params: {} })).toMatchObject(refused);
    expect(await deleteViewAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await moveViewAction({ id: crypto.randomUUID(), direction: "up" })).toMatchObject(refused);
    expect(await pinViewAction({ id: crypto.randomUUID(), pinned: true })).toMatchObject(refused);
    expect(await markViewSeenAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await setViewVisibilityAction({ id: crypto.randomUUID(), visibility: "public" })).toMatchObject(refused);
    expect(await viewInviteesAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await inviteViewFriendsAction({ id: crypto.randomUUID(), handles: ["x"] })).toMatchObject(refused);
    expect(await uninviteViewFriendAction({ id: crypto.randomUUID(), handle: "x" })).toMatchObject(refused);
    expect(await viewInviteCandidatesAction({ id: crypto.randomUUID() })).toMatchObject(refused);
    expect(await db.select().from(savedViews)).toHaveLength(0);
    expect(await db.select().from(lists)).toHaveLength(0);
  });

  it("the owner comes from the session; a smuggled userId is ignored; bad input is a clean error", async () => {
    as("a");
    const r = await saveViewAction({ ...input, userId: "b" });
    expect(r).toMatchObject({ ok: true, view: { name: "Netflix 80%+" } });
    const [row] = await db.select().from(savedViews);
    expect(row.userId).toBe("a");
    for (const bad of [null, 5, {}, { ...input, scope: "x" }, { ...input, name: "" }, { ...input, name: "x".repeat(41) }]) {
      expect(await saveViewAction(bad)).toMatchObject({ ok: false, signedIn: true });
    }
    expect(await saveViewAction(input)).toMatchObject({ ok: false, code: "duplicate" });
    expect(await db.select().from(savedViews)).toHaveLength(1);
  });

  it("acting on someone else's view is 'not found', and nothing changes", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    as("b");
    expect(await renameViewAction({ id: r.view.id, name: "Mine now" })).toMatchObject({ ok: false, code: "notfound" });
    expect(await deleteViewAction({ id: r.view.id })).toMatchObject({ ok: false, code: "notfound" });
    expect((await db.select().from(savedViews))[0].name).toBe("Netflix 80%+");
  });

  it("rate limited: the 31st change in a minute is refused", async () => {
    as("a");
    let last;
    for (let i = 0; i <= WRITE_LIMITS.views; i++) last = await saveViewAction({ ...input, name: `V${i % 15}`, replace: true });
    expect(last).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/too many/i) });
  });

  it("pin and mark-seen act on my own lists only; bad ids are clean errors", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    expect(await pinViewAction({ id: r.view.id, pinned: true, userId: "b" })).toMatchObject({ ok: true, view: { pinned: true } });
    expect(await markViewSeenAction({ id: r.view.id })).toMatchObject({ ok: true });
    for (const bad of [null, {}, { id: "x", pinned: true }, { id: r.view.id, pinned: "yes" }]) expect(await pinViewAction(bad)).toMatchObject({ ok: false, signedIn: true });
    as("b");
    expect(await pinViewAction({ id: r.view.id, pinned: false })).toMatchObject({ ok: false, code: "notfound" });
    expect(await markViewSeenAction({ id: r.view.id })).toMatchObject({ ok: false, code: "notfound" });
    expect((await db.select().from(savedViews))[0].pinned).toBe(true);
  });

  it("sharing: only the owner changes who can open it (the session's user, a smuggled userId ignored); bad values are clean errors; it is rate limited", async () => {
    as("a");
    const v = await saveViewAction(input);
    if (!v.ok) throw new Error("save failed");
    as("b");
    expect(await setViewVisibilityAction({ id: v.view.id, visibility: "public" })).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/doesn.t exist/) });
    as("a");
    for (const bad of [null, {}, { id: v.view.id, visibility: "everyone" }, { id: "x", visibility: "public" }]) expect(await setViewVisibilityAction(bad)).toMatchObject({ ok: false, signedIn: true });
    expect(await setViewVisibilityAction({ id: v.view.id, visibility: "friends", userId: "b" })).toMatchObject({ ok: true, view: { visibility: "friends" } });
    const [row] = await db.select().from(savedViews);
    expect(row).toMatchObject({ userId: "a", visibility: "friends" });
    let last;
    for (let i = 0; i < WRITE_LIMITS.views + 1; i++) last = await setViewVisibilityAction({ id: v.view.id, visibility: "friends" });
    expect(last).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
  });

  it("the page's 'I looked' call has its own rate limit: editing lists never uses it up, and looking never uses up editing", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    // use up the edit bucket (the save above was the first)
    let last;
    for (let i = 0; i < WRITE_LIMITS.views - 1; i++) last = await pinViewAction({ id: r.view.id, pinned: i % 2 === 0 });
    expect(last).toMatchObject({ ok: true });
    expect(await pinViewAction({ id: r.view.id, pinned: true })).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
    // looking still works
    expect(await markViewSeenAction({ id: r.view.id })).toMatchObject({ ok: true });
    const rows = await db.select().from(writeLimits);
    expect(rows.map((x: { bucket: string }) => x.bucket).sort()).toEqual(["viewSeen", "views"]);
  });

  it("the share box's reads (invitees, friend picker) have their own, roomier bucket: searching per keystroke never uses up editing", async () => {
    as("a");
    const r = await saveViewAction(input);
    if (!r.ok) throw new Error("save failed");
    for (let i = 0; i < WRITE_LIMITS.viewReads; i++) expect(await viewInviteCandidatesAction({ id: r.view.id, q: "x" })).toMatchObject({ ok: true });
    expect(await viewInviteCandidatesAction({ id: r.view.id, q: "x" })).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
    expect(await viewInviteesAction({ id: r.view.id })).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
    expect(WRITE_LIMITS.viewReads).toBeGreaterThan(WRITE_LIMITS.views);
    // editing is untouched
    expect(await pinViewAction({ id: r.view.id, pinned: false })).toMatchObject({ ok: true });
  });
});
