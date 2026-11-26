"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TV_ENABLED } from "@/lib/features";
import { bottomTabs, type Tab } from "@/lib/nav";
import { TabFilm, TabLibrary, TabSearch, TabTv } from "../icons";
import { SearchSheet } from "../search/header-search";
import { useCurrentTab } from "./use-nav";

const ICONS = { movies: TabFilm, tv: TabTv, search: TabSearch, library: TabLibrary } as const;

/**
 * True while a text field has focus on a touch device: the on-screen keyboard is (about to be) open and the bar would float above
 * it. A narrow desktop window (fine pointer, no on-screen keyboard) keeps the bar.
 */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const typing = (el: Element | null) => !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|reset|range|file|color|image)$/.test((el as HTMLInputElement).type)) || (el as HTMLElement).isContentEditable);
    const sync = () => setOpen(typing(document.activeElement));
    const onOut = () => setTimeout(sync, 0);
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return open;
}

/**
 * Phone only (hidden from 701px): the primary nav as an iOS-style tab bar, Movies · TV · Search · Library (TV only while the TV
 * side is on). The current tab is white with a short accent line on its top edge, the rest muted. Search opens the full-screen
 * search sheet instead of a page. Fixed, blurred like the filter bar; it sits under sheets, modals and toasts (z-50) and slides
 * away while a text field is focused (the keyboard is up).
 */
export function BottomBar({ tab, interactive = true }: { tab: Tab | null; interactive?: boolean }) {
  const tabs = bottomTabs(TV_ENABLED);
  const [searching, setSearching] = useState(false);
  const keyboard = useKeyboardOpen();
  const hidden = keyboard && !searching;
  return (
    <>
      <nav
        aria-label="Primary"
        data-bottom-bar
        inert={hidden || undefined}
        className={`fixed inset-x-0 bottom-0 z-50 border-t border-line bg-[rgb(9_13_32/0.82)] pb-[env(safe-area-inset-bottom)] backdrop-blur-[20px] backdrop-saturate-[1.8] transition-transform duration-200 min-[701px]:hidden ${hidden ? "translate-y-full" : ""}`}
      >
        <ul className="mx-auto flex h-[58px] max-w-[480px]">
          {tabs.map((t) => {
            const on = tab === t.key;
            const Icon = ICONS[t.key];
            const cls = `relative flex h-full w-full flex-col items-center justify-center gap-[3px] text-[11px] font-medium transition-colors ${on ? "text-fg" : "text-fg-3 active:text-fg"}`;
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
  return <BottomBar tab={useCurrentTab()} />;
}
