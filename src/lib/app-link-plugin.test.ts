import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "../db/schema";
import { approveLink, LINK_MAX_STARTS_PER_MINUTE } from "./app-link";
import { appLink } from "./app-link-plugin";

/** The real Better Auth endpoints (start / claim / cancel) on PGlite: cookie handling, session creation, single use. */
describe("app-link plugin endpoints", () => {
  const BASE = "http://localhost:3000";
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let auth: ReturnType<typeof makeAuth>;
  function makeAuth(d: typeof db) {
    return betterAuth({
      baseURL: BASE,
      secret: "test-secret-test-secret-test-secret-0123",
      database: drizzleAdapter(d, { provider: "pg", schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification, rateLimit: schema.rateLimit } }),
      advanced: { disableOriginCheck: false, disableCSRFCheck: false }, // Better Auth turns the origin check off under test; production has it on
      plugins: [appLink(d)],
    });
  }
  beforeAll(async () => {
    const d = drizzle(mkdtempSync(join(tmpdir(), "pg-app-link-plugin-")), { schema });
    await migrate(d, { migrationsFolder: "./drizzle" });
    db = d;
    auth = makeAuth(d);
    await db.insert(schema.user).values({ id: "owner", name: "Owner", email: "owner@example.com", emailVerified: true });
  });

  let ipCounter = 0;
  const call = (path: string, init: { cookie?: string; ip?: string } = {}) =>
    auth.handler(
      new Request(`${BASE}/api/auth/app-link/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE, "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "x-forwarded-for": init.ip ?? `10.0.0.${++ipCounter}`, ...(init.cookie ? { cookie: init.cookie } : {}) },
        body: "{}",
      }),
    );
  const setCookies = (r: Response) => r.headers.getSetCookie();
  const cookieNamed = (r: Response, part: string) => setCookies(r).find((c) => c.includes(part));
  const pair = (setCookie: string) => setCookie.split(";")[0];

  it("start: returns a code, and the secret only as an HttpOnly, SameSite=Strict, path-scoped cookie (never in the body)", async () => {
    const r = await call("start");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const body = (await r.json()) as { code: string; expiresIn: number };
    expect(body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(body.expiresIn).toBe(600);
    const c = cookieNamed(r, "app_link")!;
    expect(c).toBeTruthy();
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toContain("Path=/api/auth/app-link");
    expect(JSON.stringify(body)).not.toContain(pair(c).split("=")[1]);
    const [row] = await db.select().from(schema.appLinkCodes);
    expect(row.device).toBe("iPhone");
  });

  it("full flow: claim waits, then (after approval in Safari) creates the app's own session cookie once", async () => {
    const started = await call("start");
    const code = ((await started.json()) as { code: string }).code;
    const secretCookie = pair(cookieNamed(started, "app_link")!);

    const waiting = await call("claim", { cookie: secretCookie });
    expect(await waiting.json()).toEqual({ status: "pending" });
    expect(cookieNamed(waiting, "session_token")).toBeUndefined();

    expect(await approveLink(db, "owner", code)).toBe(true);
    const ok = await call("claim", { cookie: secretCookie });
    expect(await ok.json()).toEqual({ status: "approved" });
    const session = cookieNamed(ok, "session_token")!;
    expect(session).toMatch(/HttpOnly/i);
    expect(cookieNamed(ok, "app_link")).toMatch(/Max-Age=0/i); // the secret cookie is cleared

    // the cookie really is a session for the approver
    const me = await auth.api.getSession({ headers: new Headers({ cookie: pair(session) }) });
    expect(me?.user.id).toBe("owner");

    // single use
    const again = await call("claim", { cookie: secretCookie });
    expect(await again.json()).toEqual({ status: "gone" });
    expect(cookieNamed(again, "session_token")).toBeUndefined();
  });

  it("claim without the secret cookie, or with a made-up one, yields nothing", async () => {
    const none = await call("claim");
    expect(await none.json()).toEqual({ status: "gone" });
    const fake = await call("claim", { cookie: "better-auth.app_link=" + "A".repeat(43) });
    expect(await fake.json()).toEqual({ status: "gone" });
    expect(cookieNamed(fake, "session_token")).toBeUndefined();
  });

  it("a code approved for ANOTHER app can't be collected with this app's secret", async () => {
    const mine = await call("start");
    const theirs = await call("start");
    const theirCode = ((await theirs.json()) as { code: string }).code;
    await approveLink(db, "owner", theirCode);
    const r = await call("claim", { cookie: pair(cookieNamed(mine, "app_link")!) });
    expect(await r.json()).toEqual({ status: "pending" });
    expect(cookieNamed(r, "session_token")).toBeUndefined();
  });

  it("cancel drops the link; start is rate limited per IP", async () => {
    const s = await call("start", { ip: "7.7.7.7" });
    const cookie = pair(cookieNamed(s, "app_link")!);
    const c = await call("cancel", { cookie });
    expect(await c.json()).toEqual({ ok: true });
    expect(await (await call("claim", { cookie })).json()).toEqual({ status: "gone" });

    let last = s;
    for (let i = 0; i <= LINK_MAX_STARTS_PER_MINUTE; i++) last = await call("start", { ip: "7.7.7.7" });
    expect(last.status).toBe(429);
  });

  it("a cross-origin POST carrying cookies is refused (Better Auth's origin check)", async () => {
    const started = await call("start");
    const secretCookie = pair(cookieNamed(started, "app_link")!);
    const r = await auth.handler(new Request(`${BASE}/api/auth/app-link/claim`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example", cookie: secretCookie }, body: "{}" }));
    expect(r.status).toBe(403);
  });
});
