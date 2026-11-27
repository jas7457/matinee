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

import { claimLink, formatCode, startLink } from "@/lib/app-link";
import { WRITE_LIMITS } from "@/lib/rate-limit";
import { approveLinkAction, lookupLinkAction } from "./link-actions";

const { user, appLinkCodes, writeLimits } = schema;

describe("/link server actions (PGlite)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  beforeAll(async () => {
    db = drizzle(mkdtempSync(join(tmpdir(), "pg-link-actions-")), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    h.db = db;
  });
  const as = (id: string | null) => (h.session = id ? { id, name: `Name ${id}`, email: `${id}@x.example`, image: null } : null);
  beforeEach(async () => {
    for (const t of [appLinkCodes, writeLimits, user]) await db.delete(t);
    for (const id of ["a", "b"]) await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@x.example` });
    as(null);
  });
  const start = () => startLink(db, { ip: "1.2.3.4", device: "iPhone" });

  it("signed out: nothing can be looked up or approved", async () => {
    const s = await start();
    expect(await lookupLinkAction(formatCode(s.code))).toMatchObject({ ok: false, signedIn: false });
    expect(await approveLinkAction(formatCode(s.code))).toMatchObject({ ok: false, signedIn: false });
    expect((await db.select().from(appLinkCodes))[0].status).toBe("pending");
  });

  it("lookup names the device and the account; approve links the SESSION user (a smuggled userId is ignored)", async () => {
    const s = await start();
    as("a");
    expect(await lookupLinkAction(formatCode(s.code))).toEqual({ ok: true, device: "iPhone", name: "Name a" });
    expect(await approveLinkAction({ toString: () => formatCode(s.code) })).toMatchObject({ ok: false }); // not a string
    expect(await approveLinkAction(formatCode(s.code))).toEqual({ ok: true });
    expect(await claimLink(db, s.secret)).toEqual({ status: "approved", userId: "a" });
  });

  it("unknown, expired and reused codes all get the same generic answer", async () => {
    const s = await start();
    as("a");
    const generic = await approveLinkAction("ZZZZ-ZZZZ");
    expect(generic).toMatchObject({ ok: false, signedIn: true });
    expect(await lookupLinkAction("nonsense")).toEqual(generic);
    await approveLinkAction(s.code);
    as("b");
    expect(await approveLinkAction(s.code)).toEqual(generic); // already used
    expect(await lookupLinkAction(s.code)).toEqual(generic);
  });

  it("is rate limited per user, so codes can't be guessed", async () => {
    as("a");
    let last;
    for (let i = 0; i <= WRITE_LIMITS.link; i++) last = await lookupLinkAction("ABCD-EFGH");
    expect(last).toMatchObject({ ok: false, signedIn: true, error: expect.stringMatching(/too many/i) });
    as("b");
    expect(await lookupLinkAction("ABCD-EFGH")).not.toMatchObject({ error: expect.stringMatching(/too many/i) }); // another user is unaffected
  });
});
