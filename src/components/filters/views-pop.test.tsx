import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SavedView } from "@/lib/saved-views";
import { FiltersProvider, type FilterScope } from "../filters-provider";
import type { SavedViewsApi } from "../use-saved-views";
import { ViewsPop } from "./views-pop";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({ saveDefaults: async () => {} }));
vi.mock("@/app/view-actions", () => ({ viewStatsAction: async () => ({ ok: true, stats: {} }) }));

const view = (n: number, over: Partial<SavedView> = {}): SavedView => ({ id: `00000000-0000-4000-8000-00000000000${n}`, scope: "home", name: `List ${n}`, params: { rt: "80" }, pinned: false, seenAt: "2026-11-20T15:00:00Z", ...over });
const options = { services: [], genres: [{ id: 27, name: "Horror", movieCount: 3 }], languages: [] };
const saved = (views: SavedView[]) => ({ views, busy: false }) as unknown as SavedViewsApi;

function render(views: SavedView[], o: { scope?: FilterScope; signedIn?: boolean; url?: Record<string, string>; summaries?: Record<string, string>; startSaving?: boolean; defaults?: Record<string, string> } = {}) {
  const inner: ReactNode = createElement(ViewsPop, { saved: saved(views), startSaving: !!o.startSaving, onPick: () => {}, onSaved: () => {} });
  return renderToStaticMarkup(
    createElement(FiltersProvider as never, { scope: o.scope ?? "home", options, defaults: o.defaults ?? {}, url: o.url ?? {}, total: 5, otherLanguages: 0, signedIn: o.signedIn ?? true, views, viewSummaries: o.summaries ?? {} }, inner),
  );
}

describe("Smart lists menu", () => {
  it("this page's lists first, each a link to its page with the summary; other pages' lists under their own heading with a page tag", () => {
    const h = render([view(1), view(2, { scope: "tv", name: "Dramas" }), view(3, { scope: "theaters", name: "Hot" })], { summaries: { [view(1).id]: "Netflix · Tomatometer 80+", [view(2, { scope: "tv" }).id]: "Drama" } });
    expect(h).toContain('href="/v/00000000-0000-4000-8000-000000000001"');
    expect(h).toContain("Netflix · Tomatometer 80+");
    expect(h.indexOf("List 1")).toBeLessThan(h.indexOf("ON OTHER PAGES"));
    expect(h.indexOf("ON OTHER PAGES")).toBeLessThan(h.indexOf("Dramas"));
    expect(h).toContain(">TV<");
    expect(h).toContain(">In theaters<");
    expect(h).toContain("Manage in Library");
    expect(h).toContain("Save these filters as a smart list…");
  });
  it("the list that matches the page is checked; a pinned one shows a pin; Coming soon is tagged", () => {
    const h = render([view(1), view(2, { name: "Pinned one", pinned: true, params: { rt: "50", when: "soon" } })], { url: { rt: "80" } });
    expect(h).toMatch(/aria-current="page"[^>]*>[\s\S]*?List 1/);
    expect(h).toContain('title="Pinned"');
    expect(h).toContain("Coming soon");
  });
  it("a summary is made on the spot for a list the server hasn't described yet (just saved)", () => {
    expect(render([view(1, { params: { genres: "27", rt: "80" } })])).toContain("Horror · Tomatometer 80+");
  });
  it("empty and signed-out states explain what smart lists are", () => {
    expect(render([])).toContain("Smart lists remember a set of filters");
    const out = render([], { signedIn: false });
    expect(out).toContain("Sign in to make smart lists");
    expect(out).not.toContain("Manage in Library");
  });
  it("names are plain text", () => {
    const h = render([view(1, { name: "<script>alert(1)</script>" })]);
    expect(h).not.toContain("<script>");
    expect(h).toContain("&lt;script&gt;");
  });
  it("the save form shows the filters being saved, 'follow my services' only when my services are on screen, and pin", () => {
    const h = render([], { startSaving: true, url: { genres: "27", rt: "80" } });
    expect(h).toContain("New smart list");
    expect(h).toContain("Horror");
    expect(h).toContain("Tomatometer 80+");
    expect(h).toContain("Pin to the filter bar");
    expect(h).toContain("Save smart list");
    expect(h).not.toContain("Follow my services"); // I have no saved services here
  });
  it("'Follow my services' is offered when the page shows my saved services, and not once they were changed for this view", () => {
    expect(render([], { startSaving: true, defaults: { services: "netflix,hulu" } })).toContain("Follow my services");
    expect(render([], { startSaving: true, defaults: { services: "netflix,hulu" }, url: { services: "hulu" } })).not.toContain("Follow my services");
  });
});
