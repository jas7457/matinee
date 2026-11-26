"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { setTitleNotifyAction } from "@/app/tv-actions";
import type { NotifyMode } from "@/lib/tv-tracking";
import { effectiveNotifyMode, NOTIFY_MODES, parsePendingTv, shelfNotifyDefault } from "@/lib/tv-ui";
import { titleKey } from "@/lib/title-key";
import { Bell, BellOff, Check, Settings } from "../icons";
import { FloatingMenu, MENU_ROW } from "../lists/floating-menu";
import { useTitles } from "../titles-provider";

/**
 * The per-show bell next to the shelf buttons: "Notify me: Every release · New seasons only · Off". Without a choice of its own a show follows its
 * shelf (Watching: every release; Watched / Want to watch: new seasons; Stopped / no shelf: nothing), and the menu says so. Picking the
 * option the shelf would give anyway puts the show back on "follow the shelf" (so moving it between shelves keeps working).
 * Signed out: the menu is there; picking goes to sign-in and applies afterwards (`?do=notify.seasons`).
 */
export function NotifyBell({ showId, initialMode }: { showId: number; initialMode: NotifyMode | null }) {
  const t = useTitles();
  const [mode, setMode] = useState<NotifyMode | null>(initialMode);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const shelf = t?.get(titleKey("tv", showId))?.status ?? null;
  const def = shelfNotifyDefault(shelf);
  const effective = effectiveNotifyMode(mode, shelf);
  const signedIn = !!t?.signedIn;

  const pick = useCallback(
    async (m: NotifyMode | "default") => {
      if (!t) return;
      if (!t.signedIn) return t.signInFor(`notify.${m}`);
      const next: NotifyMode | null = m === "default" || m === shelfNotifyDefault(t.get(titleKey("tv", showId))?.status ?? null).mode ? null : m;
      const before = mode;
      setMode(next);
      setError(null);
      const r = await setTitleNotifyAction({ mediaType: "tv", tmdbId: showId, mode: next }).catch(() => null);
      if (r?.ok) return;
      setMode(before);
      setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
    },
    [t, mode, showId],
  );

  // Back from sign-in: apply the choice (once).
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !signedIn) return;
    const url = new URL(window.location.href);
    const p = parsePendingTv(url.searchParams.get("do"));
    if (p?.verb !== "notify") return;
    done.current = true;
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the URL (an external system), once
    void pick(p.mode);
  }, [signedIn, pick]);

  if (!t) return null;
  const label = NOTIFY_MODES.find((m) => m.mode === effective)!.label;
  // A slashed bell only when alerts were switched off on purpose (or the shelf is Stopped); "not on a shelf" is just a bell.
  const Icon = mode === "off" || (mode === null && shelf === "stopped") ? BellOff : Bell;
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={`Notifications for this show: ${label}`}
        title={`Notify me: ${label}`}
        onClick={(e) => {
          setError(null);
          setAnchor(anchor ? null : e.currentTarget);
        }}
        className={`inline-flex size-11 items-center justify-center rounded-full border border-line-3 bg-white/[0.08] transition-colors hover:bg-white/[0.14] ${Icon === BellOff ? "text-fg-3" : "text-fg"}`}
      >
        <Icon className="size-[18px]" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} align="left" width={300} label="Notify me" onClose={() => setAnchor(null)}>
          <p className="px-3 pb-1 pt-2 text-[13px] font-medium text-fg-3">Notify me</p>
          {NOTIFY_MODES.map((m) => {
            const on = effective === m.mode;
            const isDefault = shelf !== null && def.mode === m.mode;
            return (
              <button key={m.mode} type="button" role="menuitemradio" aria-checked={on} onClick={() => void pick(m.mode)} className={`${MENU_ROW} h-auto min-h-10 items-start py-2 ${on ? "text-fg" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className={`block ${on ? "font-semibold" : ""}`}>{m.label}</span>
                  {isDefault && <span className="block text-xs text-fg-3">Default for {def.label}</span>}
                </span>
                {on && <Check className="mt-1 size-3.5" />}
              </button>
            );
          })}
          <p className="px-3 pb-1.5 pt-1 text-xs leading-snug text-fg-3">
            {shelf === null ? "This show isn’t on a shelf, so there are no alerts unless you pick one." : mode === null ? `Following your “${def.label}” shelf.${def.extra ? ` ${def.extra}` : ""}` : "One alert per release day, never one per episode."}
          </p>
          {error && (
            <p role="alert" className="px-3 pb-2 text-[13px] leading-snug text-[#ff8a8a]">
              {error}
            </p>
          )}
          <div className="my-1 border-t border-line" />
          <Link role="menuitem" href="/settings#notifications" onClick={() => setAnchor(null)} className={`${MENU_ROW} text-[14px]`}>
            <Settings className="size-4" />
            Notification settings
          </Link>
        </FloatingMenu>
      )}
    </>
  );
}
