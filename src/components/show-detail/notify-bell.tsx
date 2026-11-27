"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { setTitleNotifyAction } from "@/app/tv-actions";
import type { NotifyMode } from "@/lib/tv-tracking";
import { bellMenu, bellState, parsePendingTv, shelfNotifyDefault } from "@/lib/tv-ui";
import { titleKey } from "@/lib/title-key";
import { Bell, BellFilled, BellOff, Check, Settings } from "../icons";
import { FloatingMenu, MENU_ROW } from "../lists/floating-menu";
import { useTitles } from "../titles-provider";

/**
 * The per-show bell next to the shelf buttons. The state is spelled out on the button (`bellState`): outlined bell "Notify me" (nothing on),
 * filled accent bell "Every release" / "New seasons" (your choice), crossed-out "Muted" (you turned off what the shelf would send), softer
 * filled bell "Every release · default for Watching" (no choice of your own, the shelf sends it). It works without a shelf: choosing
 * Every release / New seasons only sends those alerts for a show that isn't on any of your shelves.
 * Menu: a check on what is in force, the row the shelf would give is tagged, and "Use the shelf default" puts a choice back to following the shelf.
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
  const signedIn = !!t?.signedIn;

  const pick = useCallback(
    async (m: NotifyMode | "default") => {
      if (!t) return;
      if (!t.signedIn) return t.signInFor(`notify.${m}`);
      const next: NotifyMode | null = m === "default" ? null : m;
      const before = mode;
      if (next === before) return;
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
  const state = bellState(mode, shelf);
  const menu = bellMenu(mode, shelf);
  const Icon = state.kind === "muted" ? BellOff : state.kind === "off" ? Bell : BellFilled;
  const look =
    state.kind === "on"
      ? "border-accent/60 bg-accent/[0.14] text-fg [&_svg]:text-accent"
      : state.kind === "default"
        ? "border-line-3 bg-white/[0.08] text-fg [&_svg]:text-fg-2"
        : state.kind === "muted"
          ? "border-line-3 bg-white/[0.05] text-fg-3"
          : "border-line-3 bg-white/[0.08] text-fg-2 hover:text-fg";
  const full = state.note ? `${state.label} · ${state.note}` : state.label;
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-bell={state.kind}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={`Notifications for this show: ${full}`}
        onClick={(e) => {
          setError(null);
          setAnchor(anchor ? null : e.currentTarget);
        }}
        className={`inline-flex h-11 max-w-full items-center gap-2 rounded-full border px-4 text-[15px] font-semibold leading-none transition-colors hover:bg-white/[0.14] ${look}`}
      >
        <Icon className="size-[18px]" />
        <span className="min-w-0 truncate">
          {state.label}
          {state.note && <span className="font-normal text-fg-3"> · {state.note}</span>}
        </span>
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} align="left" width={300} label="Notify me" onClose={() => setAnchor(null)}>
          <p className="px-3 pb-1 pt-2 text-[13px] font-medium text-fg-3 max-[700px]:hidden">Notify me</p>
          {menu.rows.map((m) => (
            <button key={m.mode} type="button" role="menuitemradio" aria-checked={m.checked} onClick={() => void pick(m.mode)} className={`${MENU_ROW} h-auto min-h-10 items-start py-2 max-[700px]:h-auto max-[700px]:min-h-12 max-[700px]:py-2.5 ${m.checked ? "text-fg" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className={`block ${m.checked ? "font-semibold" : ""}`}>{m.label}</span>
                {m.tag && <span className="block text-xs text-fg-3">{m.tag}</span>}
              </span>
              {m.checked && <Check className="mt-1 size-3.5" />}
            </button>
          ))}
          {menu.follow && (
            <button type="button" role="menuitem" onClick={() => void pick("default")} className={`${MENU_ROW} text-[14px] text-fg-2`}>
              {menu.follow}
            </button>
          )}
          <p className="px-3 pb-1.5 pt-1 text-[13px] leading-snug text-fg-3">
            {shelf === null
              ? "This show isn’t on a shelf. Every release or New seasons only still alerts you."
              : mode === null
                ? `Following your “${def.label}” shelf.${def.extra ? ` ${def.extra}` : ""}`
                : "One alert per release day, never one per episode."}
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
