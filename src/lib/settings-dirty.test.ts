import { describe, expect, it } from "vitest";
import { isSettingsDirty, leavesPageOnClick } from "./settings-dirty";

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
