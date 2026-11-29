/**
 * Long-press on touch screens, with no React in it (so it can be tested with fake timers and a plain EventTarget).
 *
 * `createLongPress` is the timer logic: `start` arms it, `move` cancels it once the finger left a 10px circle around where it touched down,
 * `cancel` / `end` disarm it. After it fired, `suppressClick` stays true for a moment so the tap that ends the press can't also open the page.
 * `attachLongPress` wires it to an element's touch events (touchstart / move / end / cancel, a scroll anywhere, the context menu, click).
 */
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_SLOP = 10;
/** How long after a long-press a click is still swallowed (the browser's click after touchend comes within a few ms; some add up to 300ms). */
const CLICK_GUARD_MS = 700;

export type LongPressOptions = { onLongPress: () => void; ms?: number; slop?: number; now?: () => number };

export function createLongPress({ onLongPress, ms = LONG_PRESS_MS, slop = LONG_PRESS_SLOP, now = Date.now }: LongPressOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let origin: { x: number; y: number } | null = null;
  let firedAt: number | null = null;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    origin = null;
  };
  return {
    start(x: number, y: number) {
      cancel();
      firedAt = null;
      origin = { x, y };
      timer = setTimeout(() => {
        timer = undefined;
        firedAt = now();
        onLongPress();
      }, ms);
    },
    /** The finger moved: a drag (or the start of a scroll) is not a press. */
    move(x: number, y: number) {
      if (origin && Math.hypot(x - origin.x, y - origin.y) > slop) cancel();
    },
    cancel,
    /** True when the press that is ending (or just ended) already did its job. */
    fired: () => firedAt !== null,
    /** True when a click right now would be the tail of a long-press (it must not navigate). */
    suppressClick: () => firedAt !== null && now() - firedAt < CLICK_GUARD_MS,
    /** Disarm when the card goes away. */
    dispose: cancel,
  };
}

type Touchy = Event & { touches?: ArrayLike<{ clientX: number; clientY: number }>; changedTouches?: ArrayLike<{ clientX: number; clientY: number }> };

export type AttachOptions = LongPressOptions & {
  /** Press targets to leave alone (a service logo link, a button): they keep their own behaviour. */
  ignore?: (target: EventTarget | null) => boolean;
  /** Where scrolling is heard (the window; `capture` so any scroller counts). Default: nothing. */
  scroller?: EventTarget;
};

/** Listen on `el`; returns the cleanup. Touch only: a mouse never starts it. */
export function attachLongPress(el: EventTarget, opts: AttachOptions): () => void {
  const lp = createLongPress(opts);
  // The context menu a long-press brings up (Android's link menu, iOS's preview) is cancelled while a touch is on, and shortly after.
  let touching = false;
  let touchEndTimer: ReturnType<typeof setTimeout> | undefined;

  const onStart = (e: Event) => {
    const t = e as Touchy;
    if (opts.ignore?.(e.target)) return;
    if (!t.touches || t.touches.length !== 1) return lp.cancel();
    clearTimeout(touchEndTimer);
    touching = true;
    lp.start(t.touches[0].clientX, t.touches[0].clientY);
  };
  const onMove = (e: Event) => {
    const t = e as Touchy;
    if (t.touches && t.touches.length === 1) lp.move(t.touches[0].clientX, t.touches[0].clientY);
    else lp.cancel();
  };
  const onEnd = (e: Event) => {
    lp.cancel();
    if (!touching) return;
    // The finger that opened the menu lifts: no tap, no click on whatever is under it (the page link, then the sheet's backdrop).
    if (lp.fired() && e.cancelable) e.preventDefault();
    clearTimeout(touchEndTimer);
    touchEndTimer = setTimeout(() => (touching = false), 700);
  };
  const onScroll = () => lp.cancel();
  const onContext = (e: Event) => {
    if (touching) e.preventDefault();
  };
  const onClick = (e: Event) => {
    if (lp.suppressClick()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  el.addEventListener("touchstart", onStart, { passive: true });
  el.addEventListener("touchmove", onMove, { passive: true });
  el.addEventListener("touchend", onEnd);
  el.addEventListener("touchcancel", onEnd);
  el.addEventListener("contextmenu", onContext);
  el.addEventListener("click", onClick, true);
  opts.scroller?.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    lp.dispose();
    clearTimeout(touchEndTimer);
    el.removeEventListener("touchstart", onStart);
    el.removeEventListener("touchmove", onMove);
    el.removeEventListener("touchend", onEnd);
    el.removeEventListener("touchcancel", onEnd);
    el.removeEventListener("contextmenu", onContext);
    el.removeEventListener("click", onClick, true);
    opts.scroller?.removeEventListener("scroll", onScroll, { capture: true });
  };
}
