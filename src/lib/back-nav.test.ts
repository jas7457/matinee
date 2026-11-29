import { describe, expect, it } from "vitest";
import { BACK_WAIT_MS, type BackWindow, fallbackFor, performBack, showsBack } from "./back-nav";

describe("installed-app Back", () => {
  it("not on the tab roots; on every other page", () => {
    for (const p of ["/", "/theaters", "/tv", "/library", "/search", "/tv/"]) expect(showsBack(p), p).toBe(false);
    for (const p of ["/movie/1", "/tv/95396", "/person/2", "/u/matinee", "/l/abc", "/settings", "/notifications", "/friends", "/credits"]) expect(showsBack(p), p).toBe(true);
  });
  it("with no in-app history it goes to the page's parent", () => {
    expect(fallbackFor("/movie/1")).toBe("/");
    expect(fallbackFor("/tv/95396")).toBe("/tv");
    expect(fallbackFor("/l/abc")).toBe("/library#lists");
    expect(fallbackFor("/settings")).toBe("/library");
    expect(fallbackFor("/settings/privacy")).toBe("/settings");
    expect(fallbackFor("/settings/")).toBe("/library");
    expect(fallbackFor("/library/not-interested")).toBe("/library");
    expect(fallbackFor("/person/5")).toBe("/");
  });
});

function fakeWin(opts: { navigation?: { canGoBack: boolean }; href?: string } = {}) {
  const listeners = new Map<string, Set<() => void>>();
  let timer: { fn: () => void; ms: number } | null = null;
  const win = {
    navigation: opts.navigation,
    location: { href: opts.href ?? "https://x/movie/1", pathname: "/movie/1" },
    addEventListener: (t: string, l: () => void) => (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(l),
    removeEventListener: (t: string, l: () => void) => void listeners.get(t)?.delete(l),
    setTimeout: (fn: () => void, ms: number) => ((timer = { fn, ms }), 1),
    clearTimeout: () => void (timer = null),
  } satisfies BackWindow;
  return {
    win,
    emit: (t: string) => [...(listeners.get(t) ?? [])].forEach((l) => l()),
    fire: () => timer?.fn(),
    timer: () => timer,
    count: (t: string) => listeners.get(t)?.size ?? 0,
  };
}
const fakeRouter = () => {
  const calls: string[] = [];
  return { calls, router: { back: () => calls.push("back"), replace: (h: string) => calls.push(`replace ${h}`) } };
};

describe("performBack", () => {
  it("Navigation API canGoBack true: just goes back, no timer", () => {
    const w = fakeWin({ navigation: { canGoBack: true } });
    const r = fakeRouter();
    let reset = 0;
    performBack("/movie/1", r.router, w.win, () => reset++);
    expect(r.calls).toEqual(["back"]);
    expect(reset).toBe(0);
    expect(w.timer()).toBeNull();
  });
  it("Navigation API canGoBack false: resets the depth and opens the parent, never calls back", () => {
    const w = fakeWin({ navigation: { canGoBack: false } });
    const r = fakeRouter();
    let reset = 0;
    performBack("/settings/privacy", r.router, w.win, () => reset++);
    expect(r.calls).toEqual(["replace /settings"]);
    expect(reset).toBe(1);
  });
  it("canGoBack false on a tab root: depth resets, nowhere to go", () => {
    const w = fakeWin({ navigation: { canGoBack: false } });
    const r = fakeRouter();
    let reset = 0;
    performBack("/library", r.router, w.win, () => reset++);
    expect(r.calls).toEqual([]);
    expect(reset).toBe(1);
  });
  describe("without the Navigation API", () => {
    it("waits 1.5 s, then resets and opens the parent if nothing moved", () => {
      const w = fakeWin();
      const r = fakeRouter();
      let reset = 0;
      performBack("/movie/1", r.router, w.win, () => reset++);
      expect(r.calls).toEqual(["back"]);
      expect(w.timer()?.ms).toBe(BACK_WAIT_MS);
      expect(BACK_WAIT_MS).toBeGreaterThanOrEqual(1500);
      w.fire();
      expect(reset).toBe(1);
      expect(r.calls).toEqual(["back", "replace /"]);
      expect(w.count("popstate") + w.count("pagehide")).toBe(0);
    });
    it("a popstate cancels the timer", () => {
      const w = fakeWin();
      const r = fakeRouter();
      performBack("/movie/1", r.router, w.win, () => {});
      w.emit("popstate");
      expect(w.timer()).toBeNull();
      expect(w.count("pagehide")).toBe(0);
    });
    it("pagehide (a cross-document back) cancels the timer", () => {
      const w = fakeWin();
      const r = fakeRouter();
      performBack("/movie/1", r.router, w.win, () => {});
      w.emit("pagehide");
      expect(w.timer()).toBeNull();
      expect(w.count("popstate")).toBe(0);
    });
    it("a changed URL at the deadline means it moved: nothing happens", () => {
      const w = fakeWin();
      const r = fakeRouter();
      let reset = 0;
      performBack("/movie/1", r.router, w.win, () => reset++);
      w.win.location.href = "https://x/";
      w.fire();
      expect(reset).toBe(0);
      expect(r.calls).toEqual(["back"]);
    });
  });
});
