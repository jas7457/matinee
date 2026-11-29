import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachLongPress, createLongPress, LONG_PRESS_MS } from "./long-press";

const CLICK_GUARD = 700;
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createLongPress (the timer)", () => {
  it("fires once after 450ms of holding still", () => {
    const onLongPress = vi.fn();
    const lp = createLongPress({ onLongPress });
    lp.start(100, 100);
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(LONG_PRESS_MS).toBe(450);
  });

  it("a finger that moves more than 10px is a drag: cancelled; small jitter is not", () => {
    const onLongPress = vi.fn();
    const lp = createLongPress({ onLongPress });
    lp.start(100, 100);
    lp.move(106, 108); // 10px away exactly: still a press
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledTimes(1);

    lp.start(100, 100);
    vi.advanceTimersByTime(200);
    lp.move(100, 111);
    vi.advanceTimersByTime(1000);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("lifting early (or cancel) never fires it", () => {
    const onLongPress = vi.fn();
    const lp = createLongPress({ onLongPress });
    lp.start(0, 0);
    vi.advanceTimersByTime(300);
    lp.cancel();
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(lp.fired()).toBe(false);
    expect(lp.suppressClick()).toBe(false);
  });

  it("after it fired, the click that ends the press is suppressed for a moment, and a new press starts clean", () => {
    const lp = createLongPress({ onLongPress: () => {} });
    lp.start(0, 0);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(lp.fired()).toBe(true);
    expect(lp.suppressClick()).toBe(true);
    vi.advanceTimersByTime(699);
    expect(lp.suppressClick()).toBe(true);
    vi.advanceTimersByTime(2);
    expect(lp.suppressClick()).toBe(false);
    lp.start(0, 0);
    expect(lp.fired()).toBe(false);
  });
});

type Pt = { clientX: number; clientY: number };
const touch = (type: string, points: Pt[] = [], target: unknown = null) => {
  const e = new Event(type, { cancelable: true, bubbles: true });
  Object.assign(e, { touches: type === "touchend" || type === "touchcancel" ? [] : points, changedTouches: points });
  if (target) Object.defineProperty(e, "target", { value: target });
  return e;
};
const at = (x: number, y: number): Pt[] => [{ clientX: x, clientY: y }];

describe("attachLongPress (the card's touch events)", () => {
  const setup = (extra: { ignore?: (t: EventTarget | null) => boolean } = {}) => {
    const el = new EventTarget();
    const scroller = new EventTarget();
    const onLongPress = vi.fn();
    const off = attachLongPress(el, { onLongPress, scroller, ...extra });
    return { el, scroller, onLongPress, off };
  };

  it("hold still → opens; lifting the finger is cancelled so no tap / click follows; a click right after is swallowed", () => {
    const { el, onLongPress } = setup();
    el.dispatchEvent(touch("touchstart", at(10, 10)));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    const end = touch("touchend", at(10, 10));
    el.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
    const click = new Event("click", { cancelable: true });
    el.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it("a normal tap does nothing: no long-press, touchend and the click are left alone (the link opens)", () => {
    const { el, onLongPress } = setup();
    el.dispatchEvent(touch("touchstart", at(10, 10)));
    vi.advanceTimersByTime(120);
    const end = touch("touchend", at(10, 10));
    el.dispatchEvent(end);
    const click = new Event("click", { cancelable: true });
    el.dispatchEvent(click);
    vi.advanceTimersByTime(2000);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
    expect(click.defaultPrevented).toBe(false);
  });

  it("moving more than 10px (a scroll or drag) cancels; so does a scroll event anywhere", () => {
    const { el, scroller, onLongPress } = setup();
    el.dispatchEvent(touch("touchstart", at(10, 10)));
    vi.advanceTimersByTime(200);
    el.dispatchEvent(touch("touchmove", at(10, 40)));
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();

    el.dispatchEvent(touch("touchstart", at(10, 10)));
    vi.advanceTimersByTime(200);
    scroller.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("a second finger (pinch) cancels, and touchcancel cancels", () => {
    const { el, onLongPress } = setup();
    el.dispatchEvent(touch("touchstart", at(10, 10)));
    el.dispatchEvent(touch("touchstart", [...at(10, 10), ...at(50, 50)]));
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
    el.dispatchEvent(touch("touchstart", at(10, 10)));
    vi.advanceTimersByTime(100);
    el.dispatchEvent(touch("touchcancel"));
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("the native context menu is cancelled during a touch (not for a mouse right-click)", () => {
    const { el } = setup();
    const mouse = new Event("contextmenu", { cancelable: true });
    el.dispatchEvent(mouse);
    expect(mouse.defaultPrevented).toBe(false);
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    const touchMenu = new Event("contextmenu", { cancelable: true });
    el.dispatchEvent(touchMenu);
    expect(touchMenu.defaultPrevented).toBe(true);
  });

  it("a touch context menu (Android's own long-press menu) opens ours when the timer hasn't yet, once, and is cancelled", () => {
    const { el, onLongPress } = setup();
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    vi.advanceTimersByTime(200);
    const menu = new Event("contextmenu", { cancelable: true });
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    el.dispatchEvent(new Event("contextmenu", { cancelable: true }));
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("a context menu after the timer already fired is only cancelled, and one long after the touch is left alone", () => {
    const { el, onLongPress } = setup();
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    const late = new Event("contextmenu", { cancelable: true });
    el.dispatchEvent(late);
    expect(late.defaultPrevented).toBe(true);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    el.dispatchEvent(touch("touchend", at(1, 1)));
    vi.advanceTimersByTime(CLICK_GUARD + 10);
    const mouse = new Event("contextmenu", { cancelable: true });
    el.dispatchEvent(mouse);
    expect(mouse.defaultPrevented).toBe(false);
  });

  it("onLongPress gets the element the finger went down on", () => {
    const { el, onLongPress } = setup();
    const logo = {};
    el.dispatchEvent(touch("touchstart", at(1, 1), logo));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledWith(logo);
  });

  it("the scroll listener exists only while a finger is down", () => {
    const { el, scroller } = setup();
    const add = vi.spyOn(scroller, "addEventListener");
    const remove = vi.spyOn(scroller, "removeEventListener");
    expect(add).not.toHaveBeenCalled();
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    expect(add).toHaveBeenCalledWith("scroll", expect.any(Function), expect.anything());
    el.dispatchEvent(touch("touchend", at(1, 1)));
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function), expect.anything());
    // A scroll while idle changes nothing, and so does a cancelled press.
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    el.dispatchEvent(touch("touchcancel"));
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("the tap that follows an ignored press is not swallowed even after an earlier long-press", () => {
    const logo = {};
    const { el } = setup({ ignore: (t) => t === logo });
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    el.dispatchEvent(touch("touchend", at(1, 1)));
    vi.advanceTimersByTime(CLICK_GUARD + 10);
    el.dispatchEvent(touch("touchstart", at(1, 1), logo));
    const end = touch("touchend", at(1, 1), logo);
    el.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(false);
  });

  it("presses on ignored targets (a service logo link, a button) never start it", () => {
    const logo = {};
    const { el, onLongPress } = setup({ ignore: (t) => t === logo });
    el.dispatchEvent(touch("touchstart", at(1, 1), logo));
    vi.advanceTimersByTime(2000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("cleanup removes the listeners and the timer", () => {
    const { el, onLongPress, off } = setup();
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    off();
    vi.advanceTimersByTime(2000);
    expect(onLongPress).not.toHaveBeenCalled();
    el.dispatchEvent(touch("touchstart", at(1, 1)));
    vi.advanceTimersByTime(2000);
    expect(onLongPress).not.toHaveBeenCalled();
  });
});
