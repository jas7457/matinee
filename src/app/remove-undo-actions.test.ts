import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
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

import { removeTitleAction, restoreTitleAction, setTitleStatus } from "./account-actions";

const { user, userTitles, movies, writeLimits } = schema;

describe("remove and Undo server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-remove-undo-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: id, email: `${id}@x.example`, image: null } : null);
  const rows = async () => (await db.select().from(userTitles)) as { userId: string; tmdbId: number; status: string; rating: number | null }[];
  beforeEach(async () => {
    for (const t of [userTitles, writeLimits, movies, user]) await db.delete(t);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: id, email: `${id}@x.example` });
    await db.insert(movies).values({ tmdbId: 1, title: "One", sortTitle: "one" });
    as(null);
  });

  it("signed out: both refuse", async () => {
    expect(await removeTitleAction({ tmdbId: 1 })).toMatchObject({ ok: false, signedIn: false });
    expect(await restoreTitleAction({ undo: "x" })).toMatchObject({ ok: false, signedIn: false });
  });

  it("remove answers a token; Undo puts the row back with its rating, for the same user only", async () => {
    as("a");
    await setTitleStatus({ tmdbId: 1, status: "watched" });
    await db.update(userTitles).set({ rating: 16, review: "Nice" }).where(eq(userTitles.userId, "a"));
    const r = await removeTitleAction({ tmdbId: 1 });
    expect(r).toMatchObject({ ok: true, undo: expect.any(String), lost: ["rating", "review"] });
    expect(await rows()).toHaveLength(0);
    const undo = (r as { undo: string }).undo;

    as("b");
    expect(await restoreTitleAction({ undo })).toMatchObject({ ok: false });
    expect(await rows()).toHaveLength(0);

    as("a");
    expect(await restoreTitleAction({ undo })).toEqual({ ok: true });
    expect(await rows()).toMatchObject([{ userId: "a", tmdbId: 1, status: "watched", rating: 16 }]);
    expect(await restoreTitleAction({ undo: "forged.token" })).toMatchObject({ ok: false });
    expect(await restoreTitleAction({})).toMatchObject({ ok: false });
  });

  it("removing something that is on no shelf is fine and gives nothing to undo", async () => {
    as("a");
    expect(await removeTitleAction({ tmdbId: 1 })).toEqual({ ok: true });
  });
});
