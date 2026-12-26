import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keepAliveDue, SESSION_DAYS, SESSION_RENEW_DAYS } from "./session-refresh";

const H = 3_600_000;
const now = Date.UTC(2026, 11, 26, 12);

describe("staying signed in", () => {
  it("a sign-in lasts a year (under the browsers' ~400-day cookie cap) and is renewed daily", () => {
    expect(SESSION_DAYS).toBe(365);
    expect(SESSION_RENEW_DAYS).toBe(1);
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    expect(auth).toMatch(/session:\s*\{\s*expiresIn:\s*SESSION_DAYS \* 86_400,\s*updateAge:\s*SESSION_RENEW_DAYS \* 86_400\s*\}/);
  });

  it("page renders read the session without renewing it (they can't rewrite the cookie)", () => {
    const src = readFileSync("src/lib/session.ts", "utf8");
    expect(src).toContain("query: { disableRefresh: true }");
    expect(src.match(/api\.getSession\(/g)).toHaveLength(1);
  });

  it("the signed-in header renews it through the browser", () => {
    expect(readFileSync("src/components/account/account-menu.tsx", "utf8")).toContain("<SessionKeepAlive />");
    expect(readFileSync("src/components/account/session-keepalive.tsx", "utf8")).toContain("authClient\n        .getSession()");
  });

  it("pings at most about once a day", () => {
    expect(keepAliveDue(null, now)).toBe(true);
    expect(keepAliveDue("garbage", now)).toBe(true);
    expect(keepAliveDue(String(now + H), now)).toBe(true); // clock moved back
    expect(keepAliveDue(String(now - H), now)).toBe(false);
    expect(keepAliveDue(String(now - 19 * H), now)).toBe(false);
    expect(keepAliveDue(String(now - 20 * H), now)).toBe(true);
  });
});
