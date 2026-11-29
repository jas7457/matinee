import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SavedView } from "@/lib/saved-views";
import { summarizeView } from "@/lib/smart-list";
import { SERVICES_MINE } from "@/lib/view-params";
import { savedViewsRedirectTarget } from "../account/saved-views-redirect";
import { saveAndPin, useSaveParams } from "../filters/save-smart-list";
import { FiltersProvider } from "../filters-provider";
import { useSavedViews, viewsKey } from "../use-saved-views";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/v/x" }));
vi.mock("@/app/account-actions", () => ({ saveDefaults: async () => {} }));
vi.mock("@/app/view-actions", () => ({}));

const view = (n: number, over: Partial<SavedView> = {}): SavedView => ({ id: `00000000-0000-4000-8000-00000000000${n}`, scope: "home", name: `List ${n}`, params: { rt: "80" }, pinned: false, seenAt: "2026-11-20T15:00:00Z", ...over });
const options = { services: [], genres: [], languages: [] };

describe("Save changes keeps 'Follow my services'", () => {
  function params(o: { url?: Record<string, string>; initialMine: boolean; defaults?: Record<string, string> }) {
    function Probe() {
      const { params, mine, canMine } = useSaveParams(o.initialMine);
      return createElement("pre", null, JSON.stringify({ params, mine, canMine }));
    }
    const html = renderToStaticMarkup(
      createElement(FiltersProvider as never, { scope: "home", options, defaults: o.defaults ?? { services: "netflix,hulu" }, url: o.url ?? {}, total: 1, otherLanguages: 0, signedIn: true, smartList: view(1, { params: { services: SERVICES_MINE, rt: "80" } }) }, createElement(Probe)),
    );
    return JSON.parse(html.replace(/<\/?pre>/g, "").replace(/&quot;/g, '"'));
  }
  it("a list that follows my services still does after an edit that leaves the services alone", () => {
    const r = params({ initialMine: true, url: { rt: "90" } });
    expect(r).toMatchObject({ mine: true, canMine: true });
    expect(r.params.services).toBe(SERVICES_MINE);
    expect(r.params.rt).toBe("90");
  });
  it("…and with the edit marker's empty URL (everything edited back to defaults)", () => {
    expect(params({ initialMine: true, url: {} }).params.services).toBe(SERVICES_MINE);
  });
  it("a list that pinned its services stays pinned; changing the services for this visit saves those, not 'mine'", () => {
    expect(params({ initialMine: false, url: { rt: "90" } }).params.services).toBe("netflix,hulu");
    expect(params({ initialMine: true, url: { services: "max" } }).params.services).toBe("max");
  });
});

describe("saving with 'Pin to the filter bar'", () => {
  const saved = (pin: { ok: true } | { ok: false; error: string }) => ({
    save: vi.fn(async (_s: string, name: string) => ({ ok: true as const, signedIn: true, view: view(1, { name }) })),
    pin: vi.fn(async () => (pin.ok ? { ok: true as const, view: view(1, { pinned: true }) } : { ok: false as const, signedIn: true, code: "limit" as const, error: pin.error })),
  });
  it("saves and pins", async () => {
    const api = saved({ ok: true });
    expect(await saveAndPin(api as never, "home", "A", {}, false, true)).toMatchObject({ ok: true, view: { pinned: true } });
    expect(api.pin).toHaveBeenCalledWith(view(1).id, true);
  });
  it("a refused pin is reported, not swallowed; the list is still saved", async () => {
    const api = saved({ ok: false, error: "You can pin up to 3 smart lists per page. Unpin one first." });
    const r = await saveAndPin(api as never, "home", "A", {}, false, true);
    expect(r).toMatchObject({ ok: true, view: { name: "A", pinned: false }, pinError: expect.stringMatching(/up to 3/) });
  });
  it("without the switch nothing is pinned; a failed save is the save's error", async () => {
    const api = saved({ ok: true });
    expect(await saveAndPin(api as never, "home", "A", {}, false, false)).toMatchObject({ ok: true });
    expect(api.pin).not.toHaveBeenCalled();
    api.save.mockResolvedValueOnce({ ok: false, signedIn: true, code: "duplicate", error: "dup", existing: view(2) } as never);
    expect(await saveAndPin(api as never, "home", "A", {}, false, true)).toMatchObject({ ok: false, code: "duplicate", existing: { id: view(2).id } });
  });
});

describe("useSavedViews compares what the lists are, not the array", () => {
  it("the same lists in a new array have the same key; a name, a look, a pin or a filter changes it", () => {
    const a = [view(1), view(2)];
    expect(viewsKey(a.map((v) => ({ ...v })))).toBe(viewsKey(a));
    expect(viewsKey([view(1, { name: "x" }), view(2)])).not.toBe(viewsKey(a));
    expect(viewsKey([view(1, { seenAt: "2026-11-21T00:00:00Z" }), view(2)])).not.toBe(viewsKey(a));
    expect(viewsKey([view(1, { pinned: true }), view(2)])).not.toBe(viewsKey(a));
    expect(viewsKey([view(1, { params: { rt: "70" } }), view(2)])).not.toBe(viewsKey(a));
    expect(viewsKey([view(2), view(1)])).not.toBe(viewsKey(a));
  });
  it("a parent that hands over a fresh array on every render doesn't make it reset or loop", () => {
    function Probe() {
      const saved = useSavedViews([view(1), view(2)].map((v) => ({ ...v }))); // new array (and new objects) in every render pass
      return createElement("b", null, saved.views.length);
    }
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<b>2</b>");
  });
});

describe("Settings → Saved views", () => {
  it("an old #saved-views link goes to Library → Smart lists; other hashes stay put", () => {
    expect(savedViewsRedirectTarget("#saved-views")).toBe("/library#smart-lists");
    expect(savedViewsRedirectTarget("")).toBeNull();
    expect(savedViewsRedirectTarget("#profile")).toBeNull();
  });
});

describe("the summary of a list that follows my services", () => {
  const names = { genreName: () => undefined, serviceName: () => undefined };
  it("says 'All services' when I have none saved, 'My services' otherwise (or when not known)", () => {
    const p = { services: "mine", lang: "en" };
    expect(summarizeView(p, "home", names, "")).toBe("All services");
    expect(summarizeView(p, "home", names, "netflix")).toBe("My services");
    expect(summarizeView(p, "home", names)).toBe("My services");
  });
});
