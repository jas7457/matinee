"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { firstRow, MENU_ROWS, isTextField, stepRow } from "@/lib/menu-keys";
import { Sheet, usePhone } from "../sheet";

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

type MenuProps = { anchor: HTMLElement; align?: "left" | "right"; width?: number; label: string; /** Sheet title on phones (default: the label). */ title?: string; /** Replaces the sheet's title row on phones (a card's poster + title). */ header?: ReactNode; onClose: () => void; children: ReactNode };

/**
 * The little menu used on cards, the shelf button, the bell and the list picker. On a desktop it is a popup portaled to <body> and
 * positioned from its button, so rails and cards never clip it; on a phone it is the standard bottom sheet (`Sheet`), with bigger rows.
 */
export function FloatingMenu(props: MenuProps) {
  const phone = usePhone();
  if (phone)
    return (
      <Sheet label={props.label} title={props.header ? undefined : (props.title ?? props.label)} header={props.header} onClose={props.onClose}>
        <div role="menu" aria-label={props.label}>
          {props.children}
        </div>
      </Sheet>
    );
  return <PopupMenu {...props} />;
}

function PopupMenu({ anchor, align = "right", width = 240, label, onClose, children }: MenuProps) {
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
      // Arrow keys walk the rows (not while a text field inside has focus: its caret keeps them).
      const active = document.activeElement;
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && box.current?.contains(active) && !isTextField(active?.tagName)) {
        const rows = [...box.current.querySelectorAll<HTMLElement>(MENU_ROWS)];
        const to = stepRow(e.key, rows.indexOf(active as HTMLElement), rows.length);
        if (to !== null) rows[to].focus();
        e.preventDefault();
      }
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  // Focus goes into the menu once it is placed (while it is still hidden it can't take focus).
  const placed = pos !== null;
  useEffect(() => {
    if (placed && box.current) firstRow(box.current)?.focus({ preventScroll: true });
  }, [placed]);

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

/** A menu row: 40px in the desktop popup, 48px with 16px text in the phone sheet (finger-sized), pressed state on touch. */
export const MENU_ROW = "flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg active:bg-white/[0.1] max-[700px]:h-12 max-[700px]:text-[16px]";
