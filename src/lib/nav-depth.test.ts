import { beforeEach, describe, expect, it } from "vitest";
import { installNavDepth, navDepth, resetNavDepth, resetNavDepthForTests } from "./nav-depth";

/** A tiny in-memory History + window for the stack behaviour. */
function fakeHistory() {
  const entries: { state: unknown; url: string }[] = [{ state: { next: "tree" }, url: "/" }];
  let i = 0;
  const listeners: ((e: { state: unknown }) => void)[] = [];
  const h = {
    get state() {
      return entries[i].state;
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown, _u: string, url?: string) {
      entries.splice(i + 1);
      entries.push({ state, url: url ?? entries[i].url });
      i++;
    },
    replaceState(state: unknown, _u: string, url?: string) {
      entries[i] = { state, url: url ?? entries[i].url };
    },
  } as unknown as History;
  const w = { addEventListener: (_: string, l: (e: { state: unknown }) => void) => listeners.push(l) } as unknown as Window & {
    navigation?: { currentEntry: { index: number } };
  };
  const go = (n: number) => {
    if (i + n < 0 || i + n >= entries.length) return; // nothing there: no entry change, no popstate
    i += n;
    for (const l of listeners) l({ state: entries[i].state });
  };
  /** A plain `<a href="#x">`: the browser pushes an entry with state null and fires popstate, without calling pushState. */
  const hashLink = (url: string) => {
    entries.splice(i + 1);
    entries.push({ state: null, url });
    i++;
    for (const l of listeners) l({ state: null });
  };
  const jump = (n: number) => void (i = n);
  return { h, w, go, jump, hashLink, entries, at: () => entries[i], index: () => i };
}

describe("installed-app nav depth", () => {
  beforeEach(() => resetNavDepthForTests());

  it("starts at 0 on the launch page and keeps Next's own state", () => {
    const f = fakeHistory();
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(0);
    expect(f.at().state).toEqual({ next: "tree", __mtDepth: 0 });
  });

  it("push adds one, replace (a filter change) doesn't, back / forward read the entry's stamp", () => {
    const f = fakeHistory();
    installNavDepth(f.h, f.w);
    f.h.replaceState({ a: 1 }, "", "/?genre=horror"); // filters on the home page
    expect(navDepth()).toBe(0);
    f.h.pushState({ b: 1 }, "", "/library"); // Library tab
    expect(navDepth()).toBe(1);
    f.h.pushState({ c: 1 }, "", "/movie/1");
    expect(navDepth()).toBe(2);
    f.go(-1);
    expect(navDepth()).toBe(1);
    f.go(-1);
    expect(navDepth()).toBe(0);
    expect(f.at().url).toBe("/?genre=horror"); // back to the exact filters
    f.go(1);
    expect(navDepth()).toBe(1);
  });

  it("after a reload mid-stack the stamp on the current entry is kept", () => {
    const f = fakeHistory();
    installNavDepth(f.h, f.w);
    f.h.pushState({}, "", "/library");
    f.h.pushState({}, "", "/movie/2");
    resetNavDepthForTests(); // page reload: module state gone, history entries stay
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(2);
  });

  /**
   * Next's router (HistoryUpdater) has its popstate listener registered BEFORE ours and, because React flushes a transition started in
   * popstate synchronously, calls history.replaceState for the entry it landed on before our listener runs. Real trace on the
   * installed-app flow: "replaceState / -> 1" on the launch entry after Back.
   */
  function withNextRouter(f: ReturnType<typeof fakeHistory>) {
    const orig = f.w.addEventListener.bind(f.w) as (t: string, l: (e: { state: unknown }) => void) => void;
    // Next's listener first (as in the app), ours is added by installNavDepth afterwards.
    orig("popstate", () => f.h.replaceState({ __NA: true, tree: "restored" }, "", f.at().url));
    installNavDepth(f.h, f.w);
    // Next's own pushes (HistoryUpdater) carry __NA and no stamp of ours.
    return { nextPush: (url: string) => f.h.pushState({ __NA: true, tree: url }, "", url) };
  }

  it("launch → movie → Back → movie → Back lands on depth 0 with Next replacing during popstate", () => {
    const f = fakeHistory();
    const next = withNextRouter(f);
    expect(navDepth()).toBe(0);
    for (let n = 0; n < 3; n++) {
      next.nextPush("/movie/1");
      expect(navDepth()).toBe(1);
      f.go(-1);
      expect(f.at().url).toBe("/");
      expect(navDepth()).toBe(0);
      expect((f.at().state as { __mtDepth: number }).__mtDepth).toBe(0); // the entry itself stays stamped 0
    }
  });

  it("keeps the stamp when Next replaces the current entry, and a replace never inflates deeper entries", () => {
    const f = fakeHistory();
    const next = withNextRouter(f);
    next.nextPush("/movie/1");
    next.nextPush("/movie/2");
    f.h.replaceState(null, "", "/movie/2?x=1"); // a filter / season change on the page
    expect(navDepth()).toBe(2);
    f.go(-1);
    expect(navDepth()).toBe(1);
    f.go(-1);
    expect(navDepth()).toBe(0);
    f.go(2);
    expect(navDepth()).toBe(2);
  });

  it("a Back that has no entry behind it can reset the stale stamp to 0", () => {
    const f = fakeHistory();
    f.entries[0].state = { next: "tree", __mtDepth: 3 }; // restored with a stale stamp
    f.entries.push({ state: null, url: "/a" }, { state: null, url: "/b" }, { state: null, url: "/c" }); // (forward entries keep the clamp loose)
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(3);
    f.go(-1); // nothing behind: history.back() does nothing
    expect(navDepth()).toBe(3);
    resetNavDepth();
    expect(navDepth()).toBe(0);
    expect((f.at().state as { __mtDepth: number }).__mtDepth).toBe(0);
  });

  it("a #hash link (state null, popstate, no pushState) is a new page: depth + 1, never reset to 0", () => {
    const f = fakeHistory();
    installNavDepth(f.h, f.w);
    f.h.pushState({}, "", "/library");
    f.h.pushState({}, "", "/movie/2");
    expect(navDepth()).toBe(2);
    f.hashLink("/movie/2#series");
    expect(navDepth()).toBe(3);
    expect((f.at().state as { __mtDepth: number }).__mtDepth).toBe(3); // the entry got stamped
    f.go(-1);
    expect(navDepth()).toBe(2);
    f.go(1);
    expect(navDepth()).toBe(3);
  });

  it("a #hash link on the launch page: Back has something to go back to", () => {
    const f = fakeHistory();
    installNavDepth(f.h, f.w);
    f.hashLink("/#lists");
    expect(navDepth()).toBe(1);
    f.go(-1);
    expect(navDepth()).toBe(0);
  });

  it("a #hash link works when Next's popstate listener replaces the landed-on entry first", () => {
    const f = fakeHistory();
    const orig = f.w.addEventListener.bind(f.w) as (t: string, l: () => void) => void;
    orig("popstate", () => f.h.replaceState(f.h.state, "", f.at().url)); // runs before ours
    installNavDepth(f.h, f.w);
    f.h.pushState({}, "", "/movie/1");
    f.hashLink("/movie/1#cast");
    expect(navDepth()).toBe(2);
    f.go(-1);
    expect(navDepth()).toBe(1);
  });

  it("hashchange and pageshow re-read the entry we are on", () => {
    const f = fakeHistory();
    const fired: Record<string, () => void> = {};
    const w = { addEventListener: (t: string, l: () => void) => (fired[t] = l) } as unknown as Window;
    installNavDepth(f.h, w);
    f.h.pushState({}, "", "/library");
    f.entries.push({ state: null, url: "/library#x" }); // an engine that moved to an unstamped entry without popstate
    f.go(1);
    fired.hashchange();
    expect(navDepth()).toBe(2);
    f.entries[f.index()].state = { __mtDepth: 1 }; // bfcache restore of an older page
    (fired.pageshow as unknown as (e: object) => void)({ persisted: false }); // a normal load's pageshow: ignored
    expect(navDepth()).toBe(2);
    (fired.pageshow as unknown as (e: object) => void)({ persisted: true });
    expect(navDepth()).toBe(1);
  });

  it("going BACK onto an unstamped entry (Navigation API index moved down) does not grow the depth", () => {
    const f = fakeHistory();
    f.entries.push({ state: null, url: "/old1" }, { state: { __mtDepth: 2 }, url: "/cur" }); // /old1 predates our stamping
    f.jump(2);
    Object.defineProperty(f.w, "navigation", { get: () => ({ currentEntry: { index: f.index() } }) });
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(2);
    f.go(-1); // onto the unstamped entry: one step back, not forward
    expect(navDepth()).toBe(1);
  });

  it("clamps a restored stamp to what the browser can go back through", () => {
    const f = fakeHistory();
    f.entries[0].state = { next: "tree", __mtDepth: 5 }; // length 1: nothing behind
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(0);
    expect((f.at().state as { __mtDepth: number }).__mtDepth).toBe(0);
    f.h.pushState({}, "", "/a");
    f.h.pushState({}, "", "/b");
    f.entries[1].state = { __mtDepth: 9 }; // a stale stamp on a middle entry
    f.go(-1);
    expect(navDepth()).toBe(2); // length 3 → at most 2
  });

  it("prefers the Navigation API's entry index over history.length", () => {
    const f = fakeHistory();
    f.entries.push({ state: null, url: "/x" }, { state: null, url: "/y" }); // a long history …
    f.w.navigation = { currentEntry: { index: 0 } }; // … but the app's first entry
    f.entries[0].state = { __mtDepth: 4 };
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(0);
  });
});
