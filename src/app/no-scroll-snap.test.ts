import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The owner wants iOS's own momentum scrolling on horizontal rows: no CSS scroll snapping anywhere. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx|ts|css)$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

describe("no scroll snapping", () => {
  it("no snap-* utilities or scroll-snap CSS in the app", () => {
    const hits = files("src").filter((p) => /\bsnap-(x|y|both|mandatory|proximity|start|center|end|align|always)\b|scroll-snap/.test(readFileSync(p, "utf8")));
    expect(hits).toEqual([]);
  });
});
