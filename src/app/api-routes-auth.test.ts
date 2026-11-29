import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard: every API route that writes (POST / PUT / PATCH / DELETE) checks the session (or is Better Auth's own handler).
 * An unauthenticated write endpoint (design-review choices, read back by agents as the owner's decisions) once shipped and stayed.
 */
function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? routes(p) : f === "route.ts" ? [p] : [];
  });
}

describe("API write routes are authenticated", () => {
  it("every POST/PUT/PATCH/DELETE route reads the session", () => {
    const open = routes("src/app")
      .filter((p) => !p.includes("api/auth/[...all]"))
      .filter((p) => {
        const s = readFileSync(p, "utf8");
        return /export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/.test(s) && !/getSessionUser|getSession\(|auth\.api\.getSession/.test(s);
      });
    expect(open).toEqual([]);
  });
});
