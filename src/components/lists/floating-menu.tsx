"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

/** The little popup menu used on cards: portaled to <body> and positioned from its button, so rails and cards never clip it (same look as the shelf menu). */
export function FloatingMenu({ anchor, align = "right", width = 240, label, onClose, children }: { anchor: HTMLElement; align?: "left" | "right"; width?: number; label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const isClient = useIsClient();

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 20);
      const left = align === "right" ? r.right - w : r.left;
      const below = Math.round(r.bottom + 8);
      const h = box.current?.offsetHeight ?? 0;
      // Not enough room underneath: open upwards.
      const top = h && below + h > window.innerHeight - 10 && r.top - 8 - h > 10 ? Math.round(r.top - 8 - h) : below;
      setPos({ top, left: Math.round(Math.min(Math.max(10, left), window.innerWidth - w - 10)) });
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [anchor, align, width, children]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const el = e.target as Node;
      if (!box.current?.contains(el) && !anchor.contains(el)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        anchor.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  if (!isClient) return null;
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={label}
      style={{ ...(pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" as const }), width: Math.min(width, window.innerWidth - 20) }}
      className="fixed z-[75] max-h-[min(440px,calc(100vh-24px))] overflow-y-auto rounded-2xl border border-line-2 bg-pop p-1.5 shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)]"
    >
      {children}
    </div>,
    document.body,
  );
}

export const MENU_ROW = "flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg";
