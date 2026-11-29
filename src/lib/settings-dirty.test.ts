import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmLeave, isRendered, isSettingsDirty, leavesPageOnClick, makeLeaveGuard, setLeaveGuard } from "./settings-dirty";

describe("isSettingsDirty", () => {
  const saved = { services: ["netflix", "hulu"], languages: [], released: "all", minCritics: 10 };
  it("is clean for equal values, whatever the list order", () => {
    expect(isSettingsDirty({ ...saved }, saved)).toBe(false);
    expect(isSettingsDirty({ ...saved, services: ["hulu", "netflix"] }, saved)).toBe(false);
  });
  it("is dirty when a value differs, and clean again when it is changed back", () => {
    let now = { ...saved, minCritics: 20 };
    expect(isSettingsDirty(now, saved)).toBe(true);
    now = { ...now, minCritics: 10 };
    expect(isSettingsDirty(now, saved)).toBe(false);
    expect(isSettingsDirty({ ...saved, services: ["netflix"] }, saved)).toBe(true);
    expect(isSettingsDirty({ ...saved, services: ["netflix", "max"] }, saved)).toBe(true);
    expect(isSettingsDirty({ ...saved, languages: ["en"] }, saved)).toBe(true);
    expect(isSettingsDirty({ ...saved, released: "2000-" }, saved)).toBe(true);
  });
  it("tells an empty list from a missing one", () => {
    expect(isSettingsDirty({ a: [] }, { a: ["x"] })).toBe(true);
    expect(isSettingsDirty({ a: "x" }, { b: "x" })).toBe(true);
  });
});

describe("leavesPageOnClick", () => {
  const here = { origin: "https://m.test", pathname: "/settings/browsing", search: "" };
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  it("holds back plain in-app navigation only", () => {
    expect(leavesPageOnClick({ href: "/settings/privacy" }, plain, here)).toBe(true);
    expect(leavesPageOnClick({ href: "https://m.test/library" }, plain, here)).toBe(true);
    expect(leavesPageOnClick({ href: "/settings/browsing" }, plain, here)).toBe(false);
    expect(leavesPageOnClick({ href: "/settings/browsing#x" }, plain, here)).toBe(false);
    expect(leavesPageOnClick({ href: "https://elsewhere.test/" }, plain, here)).toBe(false);
    expect(leavesPageOnClick({ href: "/library", target: "_blank" }, plain, here)).toBe(false);
    expect(leavesPageOnClick({ href: "/library" }, { ...plain, metaKey: true }, here)).toBe(false);
    expect(leavesPageOnClick({ href: "/library" }, { ...plain, button: 1 }, here)).toBe(false);
    expect(leavesPageOnClick({ href: "/library" }, { ...plain, defaultPrevented: true }, here)).toBe(false);
  });
});

describe("leave guard (router-driven exits)", () => {
  afterEach(() => setLeaveGuard(null));
  it("lets everything through when no form is dirty", () => {
    expect(confirmLeave()).toBe(true);
  });
  it("asks the registered guard and returns its answer; clearing it lets exits through again", () => {
    const guard = vi.fn(() => false);
    setLeaveGuard(guard);
    expect(confirmLeave()).toBe(false);
    expect(guard).toHaveBeenCalledTimes(1);
    guard.mockReturnValue(true);
    expect(confirmLeave()).toBe(true);
    setLeaveGuard(null);
    expect(confirmLeave()).toBe(true);
    expect(guard).toHaveBeenCalledTimes(2);
  });
  it("the form's guard asks only while the form is on screen", () => {
    const ask = vi.fn(() => false);
    let shown = true;
    setLeaveGuard(makeLeaveGuard(() => shown, ask));
    expect(confirmLeave()).toBe(false); // visible: the answer is no
    expect(ask).toHaveBeenCalledTimes(1);
    shown = false; // a phone's hidden Account form behind the settings list
    expect(confirmLeave()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    ask.mockReturnValue(true);
    shown = true;
    expect(confirmLeave()).toBe(true);
  });
  it("isRendered: under display:none (no client rects) is hidden, a missing element counts as shown", () => {
    expect(isRendered({ getClientRects: () => [1] })).toBe(true);
    expect(isRendered({ getClientRects: () => [] })).toBe(false);
    expect(isRendered(null)).toBe(true);
  });
  it("is used by every exit that is not a link click: the installed app's Back and Enter in the header search", () => {
    for (const f of ["src/components/nav/back-button.tsx", "src/components/search/header-search.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("if (!confirmLeave()) return");
    }
    const hook = readFileSync("src/components/account/settings-save.tsx", "utf8");
    expect(hook).toContain("setLeaveGuard(guard)");
    expect(hook).toContain("setLeaveGuard(null)");
  });
});
