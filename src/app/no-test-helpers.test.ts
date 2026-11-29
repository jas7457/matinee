import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard: agents create temporary sign-in helpers (a route that sets the session cookie) for local testing. One slipped into a commit
 * once (an open redirect + XSS on our origin for ~8 minutes). Only Better Auth may set the session cookie; no app code writes it.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

describe("no temporary test helpers in the app", () => {
  it("no app code sets the Better Auth session cookie or is a dev/test login route", () => {
    const offenders = files("src").filter((p) => {
      const s = readFileSync(p, "utf8");
      return /session_token\s*=/.test(s) || /(dev|test|lc|tmp|temp)[-_]?login/i.test(p);
    });
    expect(offenders).toEqual([]);
  });
});
