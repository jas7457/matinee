import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHoverIntent, HOVER_DEFAULTS as D } from "./hover-intent";

function setup() {
  const log: string[] = [];
  const c = createHoverIntent<string>({ prefetch: (k) => log.push(`prefetch ${k}`), open: (k, v) => log.push(`open ${k} ${v}`), close: () => log.push("close") });
  return { c, log };
}

describe("hover intent", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts fetching early, opens after the hover delay", () => {
    const { c, log } = setup();
    c.enterCard("a");
    vi.advanceTimersByTime(D.prefetchDelay);
    expect(log).toEqual(["prefetch a"]);
    vi.advanceTimersByTime(D.openDelay - D.prefetchDelay - 1);
    expect(log).toEqual(["prefetch a"]);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(["prefetch a", "open a pointer"]);
  });

  it("a pointer that leaves before the delay never opens it (and a fly-by never even fetches)", () => {
    const { c, log } = setup();
    c.enterCard("a");
    vi.advanceTimersByTime(D.prefetchDelay - 10);
    c.leaveCard("a");
    vi.advanceTimersByTime(5000);
    expect(log).toEqual([]);
    c.enterCard("b");
    vi.advanceTimersByTime(D.openDelay - 10);
    c.leaveCard("b");
    vi.advanceTimersByTime(5000);
    expect(log).toEqual(["prefetch b"]);
    expect(c.isOpen()).toBe(false);
  });

  it("closes after the grace period when the pointer leaves the card", () => {
    const { c, log } = setup();
    c.enterCard("a");
    vi.advanceTimersByTime(D.openDelay);
    log.length = 0;
    c.leaveCard("a");
    vi.advanceTimersByTime(D.closeDelay - 1);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(["close"]);
    expect(c.isOpen()).toBe(false);
  });

  it("returning to the card cancels the pending close", () => {
    const { c, log } = setup();
    c.enterCard("a");
    vi.advanceTimersByTime(D.openDelay);
    log.length = 0;
    c.leaveCard("a");
    vi.advanceTimersByTime(100);
    c.enterCard("a");
    vi.advanceTimersByTime(10_000);
    expect(log).toEqual([]);
    expect(c.isOpen()).toBe(true);
  });

  it("one at a time: moving to another card swaps quickly (warm delay)", () => {
    const { c, log } = setup();
    c.enterCard("a");
    vi.advanceTimersByTime(D.openDelay);
    log.length = 0;
    c.leaveCard("a");
    c.enterCard("b");
    vi.advanceTimersByTime(D.warmDelay);
    expect(log).toEqual(["prefetch b", "open b pointer"]);
    vi.advanceTimersByTime(10_000);
    expect(log).toEqual(["prefetch b", "open b pointer"]); // a was replaced, no extra close
  });

  it("Esc / scroll (close) is immediate and forgets everything; hovering again starts over", () => {
    const { c, log } = setup();
    c.enterCard("a");
    vi.advanceTimersByTime(D.openDelay);
    log.length = 0;
    c.close();
    expect(log).toEqual(["close"]);
    vi.advanceTimersByTime(10_000);
    expect(log).toEqual(["close"]);
    c.enterCard("a");
    vi.advanceTimersByTime(D.openDelay);
    expect(log.at(-1)).toBe("open a pointer");
  });

  it("keyboard focus opens after a short delay; blur closes; 'i' opens at once; the card keeps it open while focused", () => {
    const { c, log } = setup();
    c.focusCard("a");
    vi.advanceTimersByTime(D.keyDelay - 1);
    expect(c.isOpen()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(log).toContain("open a keyboard");
    c.leaveCard("a"); // the mouse isn't involved: focus holds it open
    vi.advanceTimersByTime(10_000);
    expect(c.isOpen()).toBe(true);
    c.blurCard("a");
    vi.advanceTimersByTime(D.closeDelay);
    expect(c.isOpen()).toBe(false);
    log.length = 0;
    c.openNow("b");
    expect(log).toEqual(["open b keyboard"]);
  });
});
