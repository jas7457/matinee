import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SavedView } from "@/lib/saved-views";
import { SmartListRows, type SmartListRow } from "./smart-list-rows";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/view-actions", () => ({}));

const view = (n: number, over: Partial<SavedView> = {}): SavedView => ({ id: `00000000-0000-4000-8000-00000000000${n}`, scope: "home", name: `List ${n}`, params: {}, pinned: false, seenAt: "2026-11-20T15:00:00Z", visibility: "private", ...over });
const row = (v: SavedView, over: Partial<SmartListRow> = {}): SmartListRow => ({ view: v, summary: "Horror · Under 1h 40", n: 12, fresh: null, posters: ["/a.jpg"], ...over });
const html = (rows: SmartListRow[]) => renderToStaticMarkup(createElement(SmartListRows, { rows }));

describe("Library → Smart lists rows", () => {
  it("each row links to the list's page and shows its name, page tag, summary and count", () => {
    const h = html([row(view(1)), row(view(2, { scope: "tv", name: "Dramas" }), { n: 5 })]);
    expect(h).toContain('href="/v/00000000-0000-4000-8000-000000000001"');
    expect(h).toContain("List 1");
    expect(h).toContain(">At home<");
    expect(h).toContain(">TV<");
    expect(h).toContain("Horror · Under 1h 40");
    expect(h).toContain(">12<");
  });
  it("'N new' only when something is new; a pinned list says so; Coming soon is tagged", () => {
    const h = html([row(view(1), { fresh: 3 }), row(view(2, { pinned: true, params: { when: "soon" } }))]);
    expect(h).toContain("3 new");
    expect(h).not.toMatch(/>0 new</);
    expect(h).toContain('title="Pinned to the filter bar"');
    expect(h).toContain("At home · soon");
  });
  it("names render as text, never as HTML", () => {
    const h = html([row(view(1, { name: "<script>alert(1)</script>" }), { summary: "<img src=x onerror=alert(1)>" })]);
    expect(h).not.toContain("<script>");
    expect(h).not.toContain("<img src=x");
    expect(h).toContain("&lt;script&gt;");
  });
  it("every row has one '…' menu (rename, pin, move, delete live in it)", () => {
    const h = html([row(view(1)), row(view(2))]);
    expect((h.match(/aria-haspopup="menu"/g) ?? []).length).toBe(2);
    expect(h).toContain('aria-label="More for List 1"');
  });
});
