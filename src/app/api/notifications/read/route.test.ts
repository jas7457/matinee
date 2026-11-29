import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { makeDb, mkUser } from "@/test/tv-helpers";

// The real handler on a real (PGlite) database; only the session and the DB handle are stand-ins.
const h = vi.hoisted(() => ({ session: null as null | { id: string }, db: null as unknown }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => h.session }));

import { POST } from "./route";

const { notifications, writeLimits } = schema;
type Db = Awaited<ReturnType<typeof makeDb>>;
let db: Db;
beforeAll(async () => {
  db = await makeDb("notif-read-route");
  h.db = db;
});
beforeEach(async () => {
  for (const t of [notifications, writeLimits, schema.user]) await db.delete(t);
  await mkUser(db, "a");
  await mkUser(db, "b");
  h.session = { id: "a" };
});

const add = (userId: string, over: Partial<typeof notifications.$inferInsert> = {}) =>
  db.insert(notifications).values({ userId, type: "friend_request", mediaType: "movie", tmdbId: 0, dedupeKey: crypto.randomUUID(), payload: {} as never, ...over }).returning().then((r) => r[0]);
const readAt = async (id: string) => (await db.select().from(notifications).where(eq(notifications.id, id)))[0].readAt;
const call = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("https://matinee.test/api/notifications/read", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));

describe("POST /api/notifications/read (a tapped push marks its notification read)", () => {
  it("marks the session user's notification read and reports the unread count that is left", async () => {
    const n = await add("a");
    await add("a", { type: "friend_accepted" });
    const r = await call({ id: n.id }, { origin: "https://matinee.test" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, unread: 1 });
    expect(await readAt(n.id)).toBeInstanceOf(Date);
  });

  it("is idempotent: a second tap changes nothing (read time is kept) and still answers ok", async () => {
    const n = await add("a");
    await call({ id: n.id });
    const first = await readAt(n.id);
    const r = await call({ id: n.id });
    expect(r.status).toBe(200);
    expect(await readAt(n.id)).toEqual(first);
  });

  it("someone else's notification is untouched, and the answer doesn't reveal it exists (same 200 as an unknown id)", async () => {
    const theirs = await add("b");
    const mine = await add("a", { type: "friend_accepted" });
    const r = await call({ id: theirs.id });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, unread: 1 }); // only a's own unread
    expect(await readAt(theirs.id)).toBeNull();
    expect((await call({ id: crypto.randomUUID() })).status).toBe(200);
    expect(await readAt(mine.id)).toBeNull();
  });

  it("the user is always the session's: a smuggled userId in the body is ignored", async () => {
    const theirs = await add("b");
    await call({ id: theirs.id, userId: "b" });
    expect(await readAt(theirs.id)).toBeNull();
  });

  it("401 signed out (nothing written), 400 for a bad body, 415 without a JSON content type, 403 for a foreign Origin", async () => {
    const n = await add("a");
    h.session = null;
    expect((await call({ id: n.id })).status).toBe(401);
    h.session = { id: "a" };
    expect((await call({})).status).toBe(400);
    expect((await call({ id: "nope" })).status).toBe(400);
    expect((await call({ id: 5 })).status).toBe(400);
    expect((await call("{not json")).status).toBe(400);
    expect((await call({ id: n.id }, { "content-type": "text/plain" })).status).toBe(415);
    expect((await call({ id: n.id }, { origin: "https://evil.example" })).status).toBe(403);
    expect(await readAt(n.id)).toBeNull();
  });

  it("rate limited per user (429) like every write", async () => {
    const n = await add("a");
    let last = 200;
    for (let i = 0; i < 70; i++) last = (await call({ id: n.id })).status;
    expect(last).toBe(429);
  });
});
