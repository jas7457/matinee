import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SavedView } from "@/lib/saved-views";
import { FiltersProvider, type FilterScope } from "../filters-provider";
import type { SavedViewsApi } from "../use-saved-views";
import { Controls } from "./controls";
import { SaveSmartListForm } from "./save-smart-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/app/account-actions", () => ({ saveDefaults: async () => {} }));
vi.mock("@/app/view-actions", () => ({ saveViewAction: async () => ({ ok: false }), pinViewAction: async () => ({ ok: false }), renameViewAction: async () => ({ ok: false }), updateViewAction: async () => ({ ok: false }), deleteViewAction: async () => ({ ok: false }), moveViewAction: async () => ({ ok: false }), markViewSeenAction: async () => ({ ok: false }) }));

const view = (n: number, over: Partial<SavedView> = {}): SavedView => ({ id: `00000000-0000-4000-8000-00000000000${n}`, scope: "home", name: `List ${n}`, params: { rt: "80" }, pinned: false, seenAt: "2026-11-20T15:00:00Z", visibility: "private", ...over });
const options = { services: [], genres: [{ id: 27, name: "Horror", movieCount: 3 }], languages: [] };

type O = { scope?: FilterScope; signedIn?: boolean; url?: Record<string, string>; views?: SavedView[]; defaults?: Record<string, string> };
const provider = (o: O, child: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(
    createElement(FiltersProvider as never, { scope: o.scope ?? "home", options, defaults: o.defaults ?? {}, url: o.url ?? {}, total: 5, otherLanguages: 0, signedIn: o.signedIn ?? true, views: o.views ?? [], viewSummaries: {} }, child),
  );
const bar = (o: O = {}) => provider(o, createElement(Controls));
const form = (o: O = {}) => provider(o, createElement(SaveSmartListForm, { saved: { views: [], busy: false } as unknown as SavedViewsApi, scope: o.scope === "tv" ? "tv" : "home", onSaved: () => {}, onCancel: () => {} }));
const pillOrder = (h: string) => [...h.matchAll(/aria-label="([^":]+): /g)].map((m) => m[1]);

describe("browse filter bar", () => {
  it("pills in the order Score · Genres · Released · Length · Way · Language; the row scrolls sideways only", () => {
    const h = bar();
    expect(pillOrder(h).filter((n) => n !== "Sort by")).toEqual(["Minimum scores", "Genre", "Released", "Length", "How you watch", "Original language"]);
    expect(h).toMatch(/role="toolbar"[^>]*overflow-x-auto overflow-y-hidden/);
  });
  it("TV: Status comes after Length", () => {
    expect(pillOrder(bar({ scope: "tv" })).filter((n) => n !== "Sort by")).toEqual(["Minimum scores", "Genre", "Released", "Length", "Status", "How you watch", "Original language"]);
  });
  it("there is no Smart lists pill; pinned smart lists stay as pills (links to their page)", () => {
    const h = bar({ views: [view(1, { name: "Short horror", pinned: true }), view(2, { name: "Not pinned" })] });
    expect(h).not.toContain("Smart lists");
    expect(h).toContain('href="/v/00000000-0000-4000-8000-000000000001"');
    expect(h).toContain("Short horror");
    expect(h).not.toContain("Not pinned");
  });
  it("pinned smart lists sit right after the Services pill and before Score (the bar's order is Services · pinned · Score · …)", () => {
    const h = provider(
      { defaults: { services: "netflix" }, views: [view(1, { name: "Short horror", pinned: true }), view(2, { name: "Dramas", pinned: true })] },
      createElement(Controls),
    );
    const services = h.indexOf('aria-label="Services: ');
    const first = h.indexOf('href="/v/00000000-0000-4000-8000-000000000001"');
    const second = h.indexOf('href="/v/00000000-0000-4000-8000-000000000002"');
    const score = h.indexOf('aria-label="Minimum scores: ');
    expect(services).toBeGreaterThan(-1);
    expect(services).toBeLessThan(first);
    expect(first).toBeLessThan(second);
    expect(second).toBeLessThan(score);
  });
  it("'Save as smart list' appears only when the filters differ from the defaults (signed in or out)", () => {
    expect(bar()).not.toContain("Save as smart list");
    expect(bar({ url: { genres: "27" } })).toContain("Save as smart list");
    expect(bar({ url: { genres: "27" }, signedIn: false })).toContain("Save as smart list");
  });
});

describe("Save as smart list form", () => {
  it("shows the filters being saved, 'follow my services' only when my saved services are on screen, and pin", () => {
    const h = form({ url: { genres: "27", rt: "80" } });
    expect(h).toContain("Horror");
    expect(h).toContain("Tomatometer 80+");
    expect(h).toContain("Pin to the filter bar");
    expect(h).toContain("Save smart list");
    expect(h).not.toContain("Follow my services");
  });
  it("'Follow my services' is offered when the page shows my saved services, and not once they were changed for this view", () => {
    expect(form({ defaults: { services: "netflix,hulu" } })).toContain("Follow my services");
    expect(form({ defaults: { services: "netflix,hulu" }, url: { services: "hulu" } })).not.toContain("Follow my services");
  });
});
