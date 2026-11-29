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
    pushState(state: unknown, _u: string, url?: string) {
      entries.splice(i + 1);
      entries.push({ state, url: url ?? entries[i].url });
      i++;
    },
    replaceState(state: unknown, _u: string, url?: string) {
      entries[i] = { state, url: url ?? entries[i].url };
    },
  } as unknown as History;
  const w = { addEventListener: (_: string, l: (e: { state: unknown }) => void) => listeners.push(l) } as unknown as Window;
  const go = (n: number) => {
    if (i + n < 0 || i + n >= entries.length) return; // nothing there: no entry change, no popstate
    i += n;
    for (const l of listeners) l({ state: entries[i].state });
  };
  return { h, w, go, entries, at: () => entries[i] };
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
    installNavDepth(f.h, f.w);
    expect(navDepth()).toBe(3);
    f.go(-1); // nothing behind: history.back() does nothing
    expect(navDepth()).toBe(3);
    resetNavDepth();
    expect(navDepth()).toBe(0);
    expect((f.at().state as { __mtDepth: number }).__mtDepth).toBe(0);
  });
});
