"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown } from "@/components/icons";
import { MODES, type Mode } from "./mode";

/* "Has this visitor met the switcher yet?" Remembered in the browser (a real build would also set a cookie, so the server can skip the tip). */
const KEY = "matinee:mode-switch-seen";
const EVENT = "matinee:mode-switch-seen";
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const readSeen = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true;
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(KEY, "1");
  } catch {}
  window.dispatchEvent(new Event(EVENT));
};

/**
 * The part of the brand that says where you are: a quiet pill after the wordmark ("Movies ▾" / "TV ▾") that opens the switcher
 * (a popover on desktop, a bottom sheet on phones). First-time visitors on the Movies side get a small "New" dot on the pill and
 * a one-time tip under it; opening the menu, or "Got it", retires both for good.
 */
export function ModeSwitch({ mode }: { mode: Mode }) {
  const [open, setOpen] = useState(false);
  const seen = useSyncExternalStore(subscribe, readSeen, () => true);
  const [tipOk, setTipOk] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // The tip waits a beat after load so it never competes with the page arriving.
  useEffect(() => {
    const t = setTimeout(() => setTipOk(true), 600);
    return () => clearTimeout(t);
  }, []);
  // Anyone who is on the TV side has found it.
  useEffect(() => {
    if (mode === "tv") markSeen();
  }, [mode]);

  // Closing the menu (any way) is what retires the "New" cues, so they are still there while it is open.
  const close = useCallback((refocus = false) => {
    setOpen(false);
    markSeen();
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close();
    };
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    menu.current?.querySelector<HTMLElement>("[aria-current=true]")?.focus();
    const lock = !document.body.classList.contains("overflow-hidden");
    if (lock) document.body.classList.add("overflow-hidden", "min-[701px]:overflow-auto");
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      if (lock) document.body.classList.remove("overflow-hidden", "min-[701px]:overflow-auto");
    };
  }, [open, close]);

  const fresh = mode === "movies" && !seen;
  const tip = fresh && tipOk && !open;
  const here = MODES[mode];

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Browsing ${here.name}. Switch between Movies and TV`}
        onClick={() => (open ? close() : setOpen(true))}
        className={`relative flex h-8 items-center gap-1 whitespace-nowrap rounded-full pl-3 pr-2.5 text-sm font-medium text-fg transition-colors min-[701px]:h-[34px] min-[701px]:pl-3.5 min-[701px]:text-[15px] ${open ? "bg-white/[0.16]" : "bg-white/[0.08] hover:bg-white/[0.13]"}`}
      >
        {here.short}
        <ChevronDown className={`size-3.5 text-fg-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        {fresh && (
          <i aria-hidden className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-bg bg-accent-2 shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent-2)_25%,transparent)]" />
        )}
      </button>

      {tip && (
        <div role="status" className="absolute left-[-112px] top-full z-50 mt-3 w-[268px] min-[701px]:left-0 min-[701px]:w-[288px]">
          <i aria-hidden className="absolute -top-[5px] left-[151px] size-2.5 rotate-45 border-l border-t border-line-3 bg-pop min-[701px]:left-[34px]" />
          <div className="rise rounded-2xl border border-line-3 bg-pop p-4 shadow-[0_24px_60px_-14px_rgb(0_0_0/0.85)]">
            <p className="flex items-center gap-2 text-[15px] font-semibold leading-tight">
              <span className="rounded-md bg-accent-2 px-1.5 py-[3px] text-[10px] font-bold uppercase leading-none tracking-wide text-[#04231d]">New</span>
              TV shows are here
            </p>
            <p className="mt-1.5 text-[13px] leading-snug text-fg-2">Movies and TV live side by side now. Switch any time from the wordmark.</p>
            <div className="mt-3 flex items-center gap-4">
              <Link href={MODES.tv.home} onClick={markSeen} className="text-[13px] font-semibold text-fg underline decoration-line-3 underline-offset-[3px] hover:decoration-accent-2">
                Browse TV
              </Link>
              <button type="button" onClick={markSeen} className="text-[13px] font-medium text-fg-3 hover:text-fg">
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {open && (
        <>
          <div aria-hidden className="fixed inset-0 z-[55] bg-[rgb(6_4_14/0.6)] min-[701px]:hidden" onClick={() => close()} />
          <div
            ref={menu}
            role="dialog"
            aria-label="Browse Matinee"
            className="fixed inset-x-0 bottom-0 z-[60] rounded-t-[22px] border border-b-0 border-line-2 bg-pop px-2 pb-6 pt-2.5 shadow-[0_30px_70px_-16px_rgb(0_0_0/0.8),0_0_0_1px_rgb(0_0_0/0.5)] min-[701px]:absolute min-[701px]:inset-x-auto min-[701px]:bottom-auto min-[701px]:left-0 min-[701px]:top-full min-[701px]:mt-3 min-[701px]:w-[340px] min-[701px]:rounded-[20px] min-[701px]:border-b min-[701px]:px-2 min-[701px]:pb-2 min-[701px]:pt-3"
          >
            <div className="mx-auto mb-2 h-1 w-[38px] rounded-full bg-line-3 min-[701px]:hidden" />
            <p className="px-3 pb-1.5 text-xs font-medium text-fg-3 min-[701px]:pb-1">Browse Matinee</p>
            {(["movies", "tv"] as const).map((m) => {
              const o = MODES[m];
              const on = m === mode;
              return (
                <Link
                  key={m}
                  href={o.home}
                  aria-current={on ? "true" : undefined}
                  onClick={() => close()}
                  className={`flex items-center gap-3.5 rounded-xl px-3 py-3 transition-colors hover:bg-white/[0.07] focus-visible:bg-white/[0.07] ${on ? "bg-white/[0.06]" : ""}`}
                >
                  {/* The row wears its own world's dot: coral for Movies, mint for TV. */}
                  <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-bg">
                    <span className="inline-flex items-baseline font-serif text-[22px] leading-none tracking-[-0.012em]">
                      M
                      <i className={`ml-px inline-block size-[5px] rounded-full ${m === "tv" ? "bg-[#3fe0c5]" : "bg-[#ff4d7d]"}`} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="flex items-center gap-2 text-base font-semibold leading-tight">
                      {o.name}
                      {m === "tv" && !on && !seen && <span className="rounded-md bg-accent-2 px-1.5 py-[3px] text-[10px] font-bold uppercase leading-none tracking-wide text-[#04231d]">New</span>}
                    </b>
                    <span className="mt-0.5 block text-[13px] leading-snug text-fg-3">{o.blurb}</span>
                  </span>
                  {on && <Check className="size-4 shrink-0 text-fg" />}
                </Link>
              );
            })}
            <p className="mt-1 border-t border-line px-3 pb-1 pt-3 text-xs leading-snug text-fg-3 max-[700px]:mb-1">Movies and TV keep their own lists, filters and scores. One account for both.</p>
          </div>
        </>
      )}
    </div>
  );
}
