import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ALL_ON, SECTION_KEYS, SECTIONS } from "@/lib/home-sections";

vi.mock("@/app/sections-actions", () => ({ setHomeSectionsAction: vi.fn() }));

import { HomeSectionsSettings } from "./home-sections-settings";

const html = (p = ALL_ON) => renderToStaticMarkup(<HomeSectionsSettings initial={p} />);
function sw(markup: string, id: string) {
  const tag = markup.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))?.[0];
  if (!tag) throw new Error(`no switch ${id}`);
  return { on: /aria-checked="true"/.test(tag), disabled: /disabled=""/.test(tag) };
}

describe("Settings → Home sections", () => {
  it("is the #home-sections section: the row's own switch plus one per section, all on by default", () => {
    const m = html();
    expect(m).toContain('id="home-sections"');
    expect(m).toContain("Home sections");
    expect(sw(m, "sections-carousel")).toEqual({ on: true, disabled: false });
    for (const k of SECTION_KEYS) {
      expect(sw(m, `sections-${k}`)).toEqual({ on: true, disabled: false });
      expect(m).toContain(SECTIONS[k].label);
    }
  });

  it("reflects what was saved; with the row off the section switches keep their values but are greyed out", () => {
    const m = html({ carousel: false, trending: true, popular: false, because: true, friends: false });
    expect(sw(m, "sections-carousel")).toEqual({ on: false, disabled: false });
    expect(sw(m, "sections-trending")).toEqual({ on: true, disabled: true });
    expect(sw(m, "sections-popular")).toEqual({ on: false, disabled: true });
  });

  it("Reset to defaults is disabled while everything is already on", () => {
    expect(html()).toMatch(/<button[^>]*disabled=""[^>]*>Reset to defaults/);
    expect(html({ ...ALL_ON, popular: false })).not.toMatch(/<button[^>]*disabled=""[^>]*>Reset to defaults/);
  });
});
