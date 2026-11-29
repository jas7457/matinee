import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { observeStuck } from "./use-stuck";

type Entry = { isIntersecting: boolean; boundingClientRect: { top: number }; rootBounds: { top: number } | null };

class FakeIO {
  static last: FakeIO | null = null;
  options: unknown;
  disconnected = false;
  constructor(public cb: (e: Entry[]) => void, options?: unknown) {
    this.options = options;
    FakeIO.last = this;
  }
  observe() {}
  disconnect() {
    this.disconnected = true;
  }
}

function fakeEl() {
  const attrs = new Set<string>();
  return { attrs, setAttribute: (n: string) => attrs.add(n), removeAttribute: (n: string) => attrs.delete(n) } as unknown as HTMLElement & { attrs: Set<string> };
}

describe("observeStuck", () => {
  let frames: Array<() => void> = [];
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("IntersectionObserver", FakeIO);
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });
  afterEach(() => vi.unstubAllGlobals());
  const flush = () => {
    const run = frames;
    frames = [];
    run.forEach((f) => f());
  };

  it("the observer's margin only extends below the viewport (no top inset in pixels: the sentinel carries that offset in CSS)", () => {
    observeStuck({} as Element, fakeEl(), "data-stuck");
    expect((FakeIO.last?.options as { rootMargin: string }).rootMargin).toMatch(/^0px 0px \d+px 0px$/);
  });

  it("a batch of entries counts by its latest state", () => {
    const el = fakeEl();
    observeStuck({} as Element, el, "data-stuck");
    FakeIO.last!.cb([
      { isIntersecting: false, boundingClientRect: { top: -5 }, rootBounds: { top: 0 } },
      { isIntersecting: true, boundingClientRect: { top: 80 }, rootBounds: { top: 0 } },
    ]);
    expect(el.attrs.has("data-stuck")).toBe(false);
  });

  it("sets and clears the attribute from the sentinel's position", () => {
    const el = fakeEl();
    observeStuck({} as Element, el, "data-stuck");
    FakeIO.last!.cb([{ isIntersecting: false, boundingClientRect: { top: -5 }, rootBounds: { top: 0 } }]);
    expect(el.attrs.has("data-stuck")).toBe(true);
    FakeIO.last!.cb([{ isIntersecting: true, boundingClientRect: { top: 120 }, rootBounds: { top: 0 } }]);
    expect(el.attrs.has("data-stuck")).toBe(false);
  });

  it("the fade switches on two frames after the first observation (a page restored mid-scroll gets the glass at once)", () => {
    const el = fakeEl();
    observeStuck({} as Element, el, "data-pinned");
    FakeIO.last!.cb([{ isIntersecting: false, boundingClientRect: { top: -300 }, rootBounds: { top: 0 } }]);
    expect(el.attrs.has("data-pinned")).toBe(true);
    expect(el.attrs.has("data-fade")).toBe(false);
    flush();
    expect(el.attrs.has("data-fade")).toBe(false);
    flush();
    expect(el.attrs.has("data-fade")).toBe(true);
  });

  it("cleanup disconnects", () => {
    const stop = observeStuck({} as Element, fakeEl(), "data-stuck");
    stop();
    expect(FakeIO.last?.disconnected).toBe(true);
  });
});
