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
vi.mock("@/lib/auth", () => ({ getAuth: () => null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/sync/run", () => ({ syncMovie: async () => {} }));
vi.mock("@/sync/tv", () => ({ syncShow: async () => {} }));

import { WRITE_LIMITS } from "@/lib/rate-limit";
import { markNotInterestedAction, setTitleStatus, undoNotInterestedAction, unmarkNotInterestedAction } from "./account-actions";

const { user, userNotInterested, userTitles, movies, writeLimits } = schema;

describe("Not interested server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-ni-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  const rows = async () => (await db.select().from(userNotInterested)) as { userId: string; mediaType: string; tmdbId: number }[];
  beforeEach(async () => {
    for (const t of [userNotInterested, userTitles, writeLimits, movies, user]) await db.delete(t);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    await db.insert(movies).values({ tmdbId: 1, title: "One", sortTitle: "one" });
    as(null);
  });

  it("signed out: both refuse and change nothing", async () => {
    expect(await markNotInterestedAction({ tmdbId: 1 })).toMatchObject({ ok: false, signedIn: false });
    expect(await unmarkNotInterestedAction({ tmdbId: 1 })).toMatchObject({ ok: false, signedIn: false });
    expect(await rows()).toHaveLength(0);
  });

  it("marks for the session user only (a smuggled userId is dropped), reports a shelf removal, and undoes", async () => {
    as("a");
    expect(await setTitleStatus({ tmdbId: 1, status: "want_to_watch" })).toMatchObject({ ok: true });
    expect(await markNotInterestedAction({ tmdbId: 1, userId: "b" })).toEqual({ ok: true, removedFromWant: true });
    expect(await rows()).toMatchObject([{ userId: "a", mediaType: "movie", tmdbId: 1 }]);
    expect(await db.select().from(userTitles)).toHaveLength(0);
    // Undo as the client does it: back on Want to watch, which also clears Not interested
    expect(await setTitleStatus({ tmdbId: 1, status: "want_to_watch" })).toMatchObject({ ok: true });
    expect(await rows()).toHaveLength(0);
    expect(await markNotInterestedAction({ tmdbId: 1 })).toEqual({ ok: true, removedFromWant: true }); // it is on Want to watch again
    as("b");
    expect(await unmarkNotInterestedAction({ tmdbId: 1 })).toEqual({ ok: true });
    expect(await rows()).toHaveLength(1); // b can't undo a's
    as("a");
    expect(await unmarkNotInterestedAction({ tmdbId: 1 })).toEqual({ ok: true });
    expect(await rows()).toHaveLength(0);
  });

  it("undoNotInterestedAction: session user only, restores the Want to watch row exactly, validated, rate limited", async () => {
    expect(await undoNotInterestedAction({ tmdbId: 1 })).toMatchObject({ ok: false, signedIn: false });
    as("a");
    const added = new Date("2026-01-02T03:04:05Z");
    await db.insert(userTitles).values({ userId: "a", tmdbId: 1, status: "want_to_watch", addedAt: added, statusChangedAt: added, availableAtAdd: true });
    await db.insert(userTitles).values({ userId: "b", tmdbId: 1, status: "watched" });
    expect(await markNotInterestedAction({ tmdbId: 1 })).toEqual({ ok: true, removedFromWant: true });
    as("b");
    expect(await undoNotInterestedAction({ tmdbId: 1 })).toEqual({ ok: true }); // b has no mark: nothing happens to a's
    expect(await rows()).toHaveLength(1);
    as("a");
    expect(await undoNotInterestedAction({ tmdbId: 1, userId: "b" })).toEqual({ ok: true }); // a smuggled userId is dropped
    expect(await rows()).toHaveLength(0);
    const back = (await db.select().from(userTitles)).filter((r: { userId: string }) => r.userId === "a");
    expect(back).toMatchObject([{ status: "want_to_watch", addedAt: added, statusChangedAt: added, availableAtAdd: true }]);
    expect(await undoNotInterestedAction({ tmdbId: "x" })).toMatchObject({ ok: false, signedIn: true });
    expect(await undoNotInterestedAction(null)).toMatchObject({ ok: false, signedIn: true });
    for (let i = 0; i < WRITE_LIMITS.write; i++) await undoNotInterestedAction({ tmdbId: 1 });
    expect(await undoNotInterestedAction({ tmdbId: 1 })).toMatchObject({ ok: false, error: expect.stringMatching(/too many/i) });
  });

  it("bad input and unknown titles come back as an error result, not a throw", async () => {
    as("a");
    expect(await markNotInterestedAction({ tmdbId: "x" })).toMatchObject({ ok: false, signedIn: true });
    expect(await markNotInterestedAction({ tmdbId: 777 })).toMatchObject({ ok: false, signedIn: true });
    expect(await unmarkNotInterestedAction(null)).toMatchObject({ ok: false, signedIn: true });
    expect(await rows()).toHaveLength(0);
  });

  it("is rate limited like the other title actions", async () => {
    as("a");
    for (let i = 0; i < WRITE_LIMITS.write; i++) await markNotInterestedAction({ tmdbId: 1 });
    expect(await markNotInterestedAction({ tmdbId: 1 })).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/too many/i) });
    expect(await unmarkNotInterestedAction({ tmdbId: 1 })).toMatchObject({ ok: false });
  });
});
