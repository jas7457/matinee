"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { BOTTOM_TABS, type Tab } from "@/lib/nav";
import { TabFilm, TabLibrary, TabSearch, TabTv } from "../icons";
import { SearchSheet } from "../search/header-search";
import { useCurrentTab } from "./use-nav";

const ICONS = { movies: TabFilm, tv: TabTv, search: TabSearch, library: TabLibrary } as const;

/**
 * True while a text field has focus on a touch device: the on-screen keyboard is (about to be) open and the bar would float above
 * it. A narrow desktop window (fine pointer, no on-screen keyboard) keeps the bar.
 *
 * `focusout` alone isn't enough: when the focused field is removed (tapping a search result unmounts the search sheet with its
 * input still focused), WebKit fires no `focusout`, and the bar stayed hidden for good. So it also re-reads `activeElement` after
 * any tap, when the visual viewport resizes (the keyboard closing), on back / forward and bfcache restores, and whenever the caller's
 * `recheckKey` changes (the search sheet closing, a new page).
 */
export function useKeyboardOpen(recheckKey?: unknown) {
  const [open, setOpen] = useState(false);
  const sync = useCallback(() => {
    setOpen(keyboardIsOpen(window.matchMedia("(pointer: coarse)").matches, document.activeElement));
  }, []);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    // Re-reads after the event has settled (activeElement is still the old field inside `focusout`); pending ones die with the effect.
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = () => {
      const t = setTimeout(() => {
        timers.delete(t);
        sync();
      }, 0);
      timers.add(t);
    };
    const vv = window.visualViewport;
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", later);
    document.addEventListener("pointerdown", later, true);
    window.addEventListener("popstate", later);
    window.addEventListener("pageshow", later);
    vv?.addEventListener("resize", later);
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", later);
      document.removeEventListener("pointerdown", later, true);
      window.removeEventListener("popstate", later);
      window.removeEventListener("pageshow", later);
      vv?.removeEventListener("resize", later);
    };
  }, [sync]);
  useEffect(() => {
    const t = setTimeout(sync, 0);
    return () => clearTimeout(t);
  }, [recheckKey, sync]);
  return open;
}

/** The keyboard is (about to be) open: a touch device (coarse pointer) with a text field focused. Pure: the caller reads the media query and `activeElement`. */
export function keyboardIsOpen(coarsePointer: boolean, active: Element | null): boolean {
  return coarsePointer && isTypingField(active);
}

/** A focused element that opens the on-screen keyboard: a textarea, a contentEditable, or an input that takes text (not a checkbox, button, ...); never a removed (disconnected) one. */
export function isTypingField(el: Element | null): boolean {
  if (!el || !el.isConnected) return false;
  if (el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable) return true;
  return el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|reset|range|file|color|image)$/.test((el as HTMLInputElement).type);
}

/**
 * Phone only (hidden from 701px): the primary nav as an iOS-style tab bar, Movies · TV · Search · Library (TV only while the TV
 * side is on). The current tab is white with a short accent line on its top edge, the rest muted. Search opens the full-screen
 * search sheet instead of a page. Fixed, blurred like the filter bar; it sits under sheets, modals and toasts (z-50) and slides
 * away while a text field is focused (the keyboard is up).
 */
export function BottomBar({ tab, interactive = true, pathname }: { tab: Tab | null; interactive?: boolean; /** The live URL path (a new page re-checks the keyboard flag). */ pathname?: string }) {
  const tabs = BOTTOM_TABS;
  const [searching, setSearching] = useState(false);
  const keyboard = useKeyboardOpen(`${searching}|${pathname}`);
  const hidden = keyboard && !searching;
  return (
    <>
      <nav
        aria-label="Primary"
        data-bottom-bar
        inert={hidden || undefined}
        className={`fixed inset-x-0 bottom-0 z-50 border-t border-line bg-[rgb(9_13_32/0.82)] pb-[var(--tabbar-pad)] backdrop-blur-[20px] backdrop-saturate-[1.8] transition-transform duration-200 min-[701px]:hidden ${hidden ? "translate-y-full" : ""}`}
      >
        <ul className="mx-auto flex h-[var(--tabbar-row)] max-w-[480px]">
          {tabs.map((t) => {
            const on = tab === t.key;
            const Icon = ICONS[t.key];
            const cls = `relative flex h-full w-full flex-col items-center justify-center gap-[3px] text-[11px] font-medium transition-colors ${on ? "text-fg" : "text-fg-3 active:text-fg"} active:opacity-70`;
            const inner = (
              <>
                {on && <i aria-hidden className="absolute inset-x-[30%] top-[-1px] h-0.5 rounded-full bg-accent" />}
                <Icon className="size-[22px]" strokeWidth={on ? 1.9 : 1.5} />
                {t.label}
              </>
            );
            return (
              <li key={t.key} className="min-w-0 flex-1">
                {t.key === "search" ? (
                  <button type="button" aria-haspopup="dialog" disabled={!interactive} onClick={() => setSearching(true)} className={cls}>
                    {inner}
                  </button>
                ) : (
                  <Link href={t.href} aria-current={on ? "page" : undefined} className={cls}>
                    {inner}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      {searching && <SearchSheet onClose={() => setSearching(false)} />}
    </>
  );
}

/** The live version: reads the URL for the current tab. */
export function LiveBottomBar() {
  return <BottomBar tab={useCurrentTab()} pathname={usePathname()} />;
}
