"use client";

import { useEffect, useRef, useState } from "react";
import type { ShelfToast } from "@/lib/shelf-flow";

/**
 * One toast of the page's stack (see `toast-stack.ts`, rendered by `TitlesProvider`). It closes itself after a while, **but not while the pointer is
 * over it or focus is inside it** (WCAG 2.2.1: time to read and reach Undo; it starts again from the full time when the pointer / focus leaves), and
 * Escape in it closes it. A removal done from the keyboard moves focus to Undo and gives it back to the control that had it when the toast goes.
 */
export function ToastItem({ toast, onClose }: { toast: ShelfToast; onClose: () => void }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const undoButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => close.current(), toast.ms ?? (toast.undo ? 8000 : 5000));
    return () => clearTimeout(t);
  }, [paused, toast.ms, toast.undo]);

  // Each toast remembers where focus was before it took it (its own `returnTo`), so a newer toast can't lose or overwrite it.
  useEffect(() => {
    if (!toast.focusUndo || !toast.undo) return;
    const active = document.activeElement;
    const back = active instanceof HTMLElement && !active.closest("[data-toast]") ? active : null;
    undoButton.current?.focus({ preventScroll: true });
    return () => {
      if (back?.isConnected && (!document.activeElement || document.activeElement === document.body)) back.focus({ preventScroll: true });
    };
  }, [toast.focusUndo, toast.undo]);

  return (
    <div
      data-toast=""
      role={toast.undo ? "status" : "alert"}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setFocus(false)}
      onKeyDown={(e) => e.key === "Escape" && close.current()}
      className="pointer-events-auto flex w-fit max-w-full items-center gap-4 rounded-full border border-line-3 bg-pop py-3 pl-5 pr-5 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)]"
    >
      <span className="min-w-0">{toast.text}</span>
      {toast.undo && (
        <button ref={undoButton} type="button" onClick={() => void toast.undo?.()} className="-my-1 -mr-2 shrink-0 rounded-full px-3 py-1 font-semibold text-fg underline-offset-2 transition-colors hover:bg-white/[0.1]">
          Undo
        </button>
      )}
    </div>
  );
}
