import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * A smart list's page is a destination page: rendering it must write nothing (no "seen", no counters). The visit is recorded by a server
 * action the browser calls after the page has been on screen (`SmartListProvider`), never by the page itself.
 */
describe("/v/[id] writes nothing", () => {
  const page = readFileSync("src/app/v/[id]/page.tsx", "utf8");
  it("the page file never imports or calls anything that writes", () => {
    expect(page).not.toMatch(/markSeen|markViewSeen|setPinned|createView|updateViewParams|deleteView|renameView|\.insert\(|\.update\(|\.delete\(|after\(/);
    expect(page).not.toContain("view-actions");
  });
  it("what is opened is decided by the session's user id (owner, shared with them, or open to anyone), a miss is a plain 404, and it's never indexed", () => {
    expect(page).toContain("viewFor(user?.id ?? null, id)");
    expect(page).toContain("getViewForViewer(db, viewerId, id)");
    expect(page.match(/getViewForViewer\(/g)).toHaveLength(1); // one lookup per request, shared by the metadata and the page
    expect(page).toContain('found.access.role !== "owner"');
    expect(page).toContain("notFound()");
    expect(readFileSync("src/lib/page-title.ts", "utf8")).toMatch(/robots: \{ index: false/);
  });
  it("a viewer's page is read only: none of the owner's controls, no writes, no 'seen'", () => {
    const shared = readFileSync("src/app/v/[id]/shared.tsx", "utf8");
    expect(shared).not.toMatch(/Controls|EditedBar|SmartListHead|SmartListMenu|SmartListProvider|useSavedViews|view-actions|markSeen|\.insert\(|\.update\(|\.delete\(/);
    expect(shared).toContain("readOnly");
  });
  it("the page reads its URL through readSmartListUrl (the edit marker), and each list gets its own client state", () => {
    expect(page).toContain("readSmartListUrl(");
    expect(page).not.toMatch(/EDIT_KEYS/);
    expect(page).toMatch(/<FiltersProvider\s+key=\{view\.id\}/);
    expect(page).toMatch(/<SmartListProvider key=\{view\.id\}/);
  });
  it("the visit is recorded from the browser, after a delay, never during render", () => {
    const client = readFileSync("src/components/smart-list/smart-list-page.tsx", "utf8");
    expect(client).toMatch(/setTimeout\(mark, SEEN_AFTER_MS\)/);
    expect(client).toContain("markSeen");
    expect(client.startsWith('"use client"')).toBe(true);
  });
});
