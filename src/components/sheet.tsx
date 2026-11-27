"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Close } from "./icons";
import { shouldDismiss } from "@/lib/sheet";

/**
 * The phone bottom sheet, one component for every sheet on the site (shelf menu, add-to-list, notify bell, list item menu, season
 * episodes) and the hook + handle the filter sheets share. iOS conventions: a grabber you can drag down to dismiss, rounded top corners,
 * a dimmed backdrop you can tap, a max height of 88% of the screen with the content scrolling inside, the home-indicator inset kept clear,
 * the page behind locked, focus moved into the sheet and handed back to the opener when it closes, and it follows the on-screen keyboard.
 */

/** The phone layout (same breakpoint as the bottom tab bar and everything else that switches at 700px). */
export const PHONE_QUERY = "(max-width: 700px)";

const subscribePhone = (cb: () => void) => {
  const m = window.matchMedia(PHONE_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** True on a phone-width screen (false while server rendering). */
export const usePhone = () =>
  useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

let locks = 0;
/** Freezes the page behind a sheet (reference counted, so stacked sheets are fine). */
export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return;
    if (locks++ === 0) document.body.style.overflow = "hidden";
    return () => {
      if (--locks === 0) document.body.style.overflow = "";
    };
  }, [active]);
}

/**
 * Drag-to-dismiss: returns the `handle` props. Spread them on the grabber (and any header you want draggable); put `panel` on the sheet. While dragging the sheet
 * follows the finger; letting go past ~110px (or with a quick flick) closes it, otherwise it springs back.
 */
export function useSheetDrag(panel: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  const state = useRef<{ y0: number; t0: number; dy: number } | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  const set = useCallback(
    (transform: string, transition: string) => {
      const el = panel.current;
      if (!el) return;
      el.style.setProperty("transition", transition);
      el.style.setProperty("transform", transform);
    },
    [panel],
  );
  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Buttons inside a draggable header (Close, Mark watched) are taps, not drag starts.
    if ((e.target as Element).closest("button, a, input, textarea, select, [role=radio]")) return;
    state.current = { y0: e.clientY, t0: e.timeStamp, dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);
  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const s = state.current;
    if (!s) return;
    s.dy = Math.max(0, e.clientY - s.y0);
    set(`translateY(${s.dy}px)`, "none");
  }, [set]);
  const end = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const s = state.current;
    state.current = null;
    if (!s) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (e.type !== "pointercancel" && shouldDismiss(s.dy, e.timeStamp - s.t0)) {
      set("translateY(100%)", "transform 0.2s ease-out");
      setTimeout(() => close.current(), 190);
    } else {
      set("", "transform 0.22s cubic-bezier(0.32, 0.72, 0, 1)");
    }
  }, [set]);

  return { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end, style: { touchAction: "none" } as CSSProperties };
}

export type SheetDragHandle = ReturnType<typeof useSheetDrag>;

/** The grabber. Phones only (hidden from 701px, where the filter popovers are popovers). */
export function SheetHandle({ handle }: { handle: SheetDragHandle }) {
  return (
    <div {...handle} aria-hidden className="flex h-6 flex-none cursor-grab items-end justify-center pb-1.5 min-[701px]:hidden">
      <i className="h-1 w-[38px] rounded-full bg-line-3" />
    </div>
  );
}

/** Keeps a fixed panel inside what the on-screen keyboard leaves visible: sets --kb (how much of the bottom the keyboard covers), --vvh (the visible height) and --vvt (how far iOS panned the visible area down). */
export function useKeyboardInset(panel: React.RefObject<HTMLDivElement | null>, active = true) {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = panel.current;
    if (!active || !vv || !el) return;
    const sync = () => {
      el.style.setProperty("--kb", `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`);
      el.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
      el.style.setProperty("--vvt", `${Math.round(vv.offsetTop)}px`);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, [panel, active]);
}

export type SheetProps = {
  /** Accessible name of the dialog. */
  label: string;
  onClose: () => void;
  /** A visible title row (title left, Close right). Leave out when `header` brings its own. */
  title?: string;
  /** Custom header content, placed under the grabber and draggable (buttons inside stay taps). */
  header?: ReactNode;
  children: ReactNode;
  /** Classes for the scrolling body (default: side padding for rows). */
  bodyClassName?: string;
  /** Theme variables (the show page's per-poster colors). */
  style?: CSSProperties;
  /** Content pinned under the scrolling body, above the home-indicator inset (a primary button). */
  footer?: ReactNode;
};

/** A phone bottom sheet, portaled to <body>. Callers decide when to render it (`usePhone()`). */
export function Sheet({ label, onClose, title, header, children, bodyClassName = "px-2", style, footer }: SheetProps) {
  const isClient = useIsClient();
  const panel = useRef<HTMLDivElement>(null);
  const handle = useSheetDrag(panel, onClose);
  useScrollLock();
  useKeyboardInset(panel);

  // Escape closes; focus moves into the sheet and goes back to what opened it.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!isClient) return;
    const opener = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", key);
    const el = panel.current;
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>("[autofocus], [role=menuitemradio][aria-checked=true]") ?? el).focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", key);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [panel, isClient]);

  if (!isClient) return null;
  return createPortal(
    <>
      <div onClick={onClose} aria-hidden className="sheet-backdrop fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)]" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        style={style}
        className="sheet-in fixed inset-x-0 bottom-[var(--kb,0px)] z-[60] flex max-h-[min(88dvh,calc(var(--vvh,100dvh)-12px))] flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_-20px_60px_-16px_rgb(0_0_0/0.7)] outline-none"
      >
        <SheetHandle handle={handle} />
        {title && !header ? (
          <div {...handle} className="flex flex-none items-center gap-3 px-[18px] pb-1">
            <b className="min-w-0 flex-1 truncate text-[17px] font-semibold">{title}</b>
            <button type="button" aria-label="Close" onClick={onClose} className="btn btn-circle -mr-2 size-11 text-fg-2">
              <Close className="size-5" />
            </button>
          </div>
        ) : header ? (
          <div {...handle} className="flex-none">
            {header}
          </div>
        ) : null}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${bodyClassName} ${footer ? "" : "pb-[calc(14px+env(safe-area-inset-bottom))]"}`}>{children}</div>
        {footer && <div className="flex-none px-4 pb-[calc(14px+env(safe-area-inset-bottom))] pt-1.5">{footer}</div>}
      </div>
    </>,
    document.body,
  );
}
