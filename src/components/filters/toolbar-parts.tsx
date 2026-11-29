"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SheetHandle, useKeyboardInset, useSheetDrag } from "../sheet";
import { Check, ChevronDown } from "../icons";
import { lengthLabel, parseReleased, releasedPresets } from "@/lib/movie-filters";
import { PopBody, PopHead } from "./popover-parts";

/**
 * The pieces every pill toolbar shares (list pages, the Library / profile activity browser): the pill, the popover (a dropdown on a
 * computer, a bottom sheet with a "Show N titles" button on a phone) and the menu rows. Each toolbar owns its params and menus.
 */

export const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);

/** Which menu is open and where: closes on Escape / outside click, locks page scroll under the phone sheet, places the dropdown under its pill. */
export function useToolbarMenus<N extends string>(widths: Record<N, number>) {
  const [open, setOpen] = useState<{ name: N; anchor: HTMLElement } | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const dragHandle = useSheetDrag(dialog, () => setOpen(null));
  useKeyboardInset(dialog, !!open);
  const isClient = useIsClient();

  const close = useCallback(() => setOpen(null), []);
  const openMenu = (name: N, anchor: HTMLElement) => {
    setOpen((cur) => (cur?.name === name ? null : { name, anchor }));
    setRect(anchor.getBoundingClientRect());
  };

  useEffect(() => {
    if (!open) return;
    const place = () => setRect(open.anchor.getBoundingClientRect());
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        open.anchor.focus();
      }
    };
    const outside = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!dialog.current?.contains(t) && !t?.closest("[aria-haspopup]")) setOpen(null);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    document.body.classList.add("overflow-hidden", "min-[701px]:overflow-auto");
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      document.body.classList.remove("overflow-hidden", "min-[701px]:overflow-auto");
    };
  }, [open]);

  const width = open && typeof window !== "undefined" ? Math.min(widths[open.name], window.innerWidth - 20) : 0;
  const left = (() => {
    if (!open || typeof window === "undefined") return 10;
    const l = !rect ? 10 : rect.left + width > window.innerWidth - 10 ? rect.right - width : rect.left;
    return Math.round(Math.min(Math.max(10, l), window.innerWidth - width - 10));
  })();
  return { open, openMenu, close, rect, dialog, dragHandle, isClient, left, width };
}
export type ToolbarMenus<N extends string> = ReturnType<typeof useToolbarMenus<N>>;

/**
 * A filter / sort pill that opens a menu. `on`: a value is set (filled pill). `dot`: a small coral dot on a phone (the pill is just an
 * icon there, so the dot says "not the default"); `phoneIconOnly` also hides the chevron on a phone.
 */
export function ToolPill({ aria, on, isOpen, onOpen, children, dot = false, phoneIconOnly = false }: { aria: string; on: boolean; isOpen: boolean; onOpen: (anchor: HTMLElement) => void; children: ReactNode; dot?: boolean; phoneIconOnly?: boolean }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={aria}
      onClick={(e) => onOpen(e.currentTarget)}
      className={`hit press relative flex h-9 max-[700px]:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${on ? "bg-fg text-bg hover:bg-fg-2" : isOpen ? "bg-white/[0.14] text-fg" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
    >
      {children}
      <ChevronDown className={`size-3 transition-transform duration-200 ${on ? "opacity-70" : "text-fg-3"} ${isOpen ? "rotate-180" : ""} ${phoneIconOnly ? "max-[700px]:hidden" : ""}`} />
      {dot && <i aria-hidden className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-2 ring-bg min-[701px]:hidden" />}
    </button>
  );
}

/** A plain on / off pill ("On my services"). */
export function TogglePill({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`hit press flex h-9 max-[700px]:h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${on ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}
    >
      {children}
    </button>
  );
}

/** The open menu: a popover under its pill (computer) or a bottom sheet with a done button (phone). */
export function ToolbarDialog<N extends string>({ menus, label, done, children }: { menus: ToolbarMenus<N>; label: string; /** "Show 12 titles": the phone sheet's button. */ done: string; children: ReactNode }) {
  const { open, rect, dialog, dragHandle, isClient, left, width, close } = menus;
  if (!isClient || !open) return null;
  return createPortal(
    <>
      <div onClick={close} className="sheet-backdrop fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)] min-[701px]:hidden" />
      <div
        ref={dialog}
        role="dialog"
        aria-label={label}
        style={{ "--l": `${left}px`, "--t": `${Math.round((rect?.bottom ?? 0) + 10)}px`, "--w": `${width}px` } as React.CSSProperties}
        className="sheet-in fixed z-[60] flex max-h-[min(560px,calc(100vh-120px))] flex-col overflow-hidden rounded-t-[22px] border border-b-0 border-line-2 bg-pop shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)] max-[700px]:inset-x-0 max-[700px]:bottom-[var(--kb,0px)] max-[700px]:max-h-[min(88dvh,calc(var(--vvh,100dvh)-12px))] min-[701px]:left-[var(--l)] min-[701px]:top-[var(--t)] min-[701px]:w-[var(--w)] min-[701px]:rounded-[20px] min-[701px]:border-b"
      >
        <SheetHandle handle={dragHandle} />
        {children}
        <button type="button" onClick={close} className="btn btn-primary mx-4 mb-[calc(14px+env(safe-area-inset-bottom))] mt-1.5 h-[50px] text-base min-[701px]:hidden">
          {done}
        </button>
      </div>
    </>,
    document.body,
  );
}

export function Radio({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={`flex w-full items-center gap-3 rounded-[11px] px-2.5 py-2.5 text-left text-[15px] transition-colors hover:bg-s3 ${on ? "font-semibold" : ""}`}>
      <span className="flex-1">{label}</span>
      {on && <Check className="size-3.5" />}
    </button>
  );
}

/** Released: Any year, This year, Last 5 years, or a range of years. */
export function ReleasedMenu({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const spec = parseReleased(value);
  const thisYear = new Date().getFullYear();
  const [from, setFrom] = useState(spec.kind === "range" ? String(spec.from) : "");
  const [to, setTo] = useState(spec.kind === "range" && spec.to !== null ? String(spec.to) : "");
  const apply = () => {
    const f = /^\d{4}$/.test(from) ? from : "";
    const t = /^\d{4}$/.test(to) ? to : "";
    if (!f && !t) return;
    onPick(`${f}-${t}`);
  };
  return (
    <>
      <PopHead title="Released" onClear={value !== "all" ? () => onPick("all") : undefined} />
      <PopBody>
        <Radio on={value === "all"} label="Any year" onClick={() => onPick("all")} />
        {releasedPresets(thisYear).map((p) => (
          <Radio key={p.key} on={value === p.value} label={`${p.label} · ${p.hint}`} onClick={() => onPick(p.value)} />
        ))}
        <div className="mt-2 border-t border-line px-2.5 pt-3.5">
          <p className="mb-2 text-[13px] font-medium text-fg-2">Between years</p>
          <div className="flex items-center gap-2">
            <input inputMode="numeric" maxLength={4} value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ""))} placeholder="From" aria-label="From year" className="num h-10 w-[84px] rounded-[11px] border border-line-2 bg-bg px-3 text-sm text-fg focus:border-line-3 focus:outline-none" />
            <span className="text-fg-3">to</span>
            <input inputMode="numeric" maxLength={4} value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))} placeholder="Now" aria-label="To year" className="num h-10 w-[84px] rounded-[11px] border border-line-2 bg-bg px-3 text-sm text-fg focus:border-line-3 focus:outline-none" />
            <button type="button" onClick={apply} className="ml-auto h-10 rounded-full border border-line-3 px-4 text-sm font-medium hover:border-fg-3">
              Apply
            </button>
          </div>
        </div>
      </PopBody>
    </>
  );
}

/** Length: Any length + the presets, one choice. */
export function LengthMenu({ value, presets, onPick }: { value: number | null; presets: readonly number[]; onPick: (v: number | null) => void }) {
  return (
    <>
      <PopHead title="Length" onClear={value !== null ? () => onPick(null) : undefined} />
      <PopBody>
        <Radio on={value === null} label="Any length" onClick={() => onPick(null)} />
        {presets.map((m) => (
          <Radio key={m} on={value === m} label={lengthLabel(m)} onClick={() => onPick(m)} />
        ))}
      </PopBody>
    </>
  );
}
