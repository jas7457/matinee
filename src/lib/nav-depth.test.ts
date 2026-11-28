import { beforeEach, describe, expect, it } from "vitest";
import { installNavDepth, navDepth, resetNavDepthForTests } from "./nav-depth";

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
});
