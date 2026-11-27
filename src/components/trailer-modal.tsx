"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { embedUrl, isYoutubeKey, watchUrl } from "@/lib/trailer";
import { ChevronRight, Close } from "./icons";

const useIsClient = () => useSyncExternalStore(() => () => {}, () => true, () => false);
/** Theme variables the overlay copies from the page (the movie page tints them per poster; the portal sits outside that). */
const THEME_VARS = ["--accent", "--accent-hi", "--s1", "--s2", "--line-2", "--line-3", "--fg", "--fg-2"] as const;

/**
 * A button that plays a trailer in an overlay, on this site. The YouTube embed (privacy-enhanced, nocookie) is only
 * created when opened and removed on close, which stops playback. No server round trip.
 * `syncUrl`: reflect the open state as `?trailer=1` (a history entry, so Back closes it) and open on load when present.
 */
export function TrailerButton({
  videoKey,
  title,
  className,
  children,
  syncUrl = false,
  onOpenChange,
}: {
  videoKey: string;
  title: string;
  className?: string;
  children: ReactNode;
  syncUrl?: boolean;
  /** Told when the overlay opens / closes (the hover preview card stays open while it is). */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<React.CSSProperties>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const pushed = useRef(false);
  const isClient = useIsClient();
  const valid = isYoutubeKey(videoKey);
  const notify = useRef(onOpenChange);
  useEffect(() => {
    notify.current = onOpenChange;
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    notify.current?.(open);
  }, [open]);

  const show = useCallback(() => {
    const cs = trigger.current ? getComputedStyle(trigger.current) : null;
    if (cs) setTheme(Object.fromEntries(THEME_VARS.map((v) => [v, cs.getPropertyValue(v).trim()]).filter(([, val]) => val)));
    setOpen(true);
  }, []);

  const openIt = useCallback(() => {
    show();
    if (syncUrl) {
      const url = new URL(window.location.href);
      url.searchParams.set("trailer", "1");
      window.history.pushState(window.history.state, "", url);
      pushed.current = true;
    }
  }, [show, syncUrl]);

  const closeIt = useCallback(() => {
    setOpen(false);
    if (syncUrl && pushed.current) {
      pushed.current = false;
      window.history.back();
    } else if (syncUrl && new URL(window.location.href).searchParams.has("trailer")) {
      // Opened from a shared ?trailer=1 link: there is no entry of ours to go back to.
      const url = new URL(window.location.href);
      url.searchParams.delete("trailer");
      window.history.replaceState(window.history.state, "", url);
    }
    trigger.current?.focus();
  }, [syncUrl]);

  // Open on load from ?trailer=1; Back/Forward toggles it.
  useEffect(() => {
    if (!syncUrl || !valid) return;
    const has = () => new URL(window.location.href).searchParams.has("trailer");
    if (has()) {
      show();
    }
    const pop = () => {
      if (has()) show();
      else {
        pushed.current = false;
        setOpen(false);
        trigger.current?.focus();
      }
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [syncUrl, valid, show]);

  // While open: lock scroll, focus the close button, Escape closes, Tab stays inside.
  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeIt();
      } else if (e.key === "Tab") {
        const f = Array.from(document.querySelectorAll<HTMLElement>("[data-trailer-focus]"));
        if (!f.length) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : i === f.length - 1 ? 0 : i + 1;
        e.preventDefault();
        f[next].focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", key);
    };
  }, [open, closeIt]);

  if (!valid) return null;
  return (
    <>
      <button ref={trigger} type="button" onClick={openIt} aria-haspopup="dialog" aria-label={`Watch trailer: ${title}`} className={className}>
        {children}
      </button>
      {isClient &&
        open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Trailer: ${title}`}
            style={theme}
            // Clicking the dark area (not the player) closes it.
            onClick={(e) => e.target === e.currentTarget && closeIt()}
            className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-[rgb(4_3_12/0.8)] pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-md min-[701px]:p-8"
          >
            <div className="w-full max-w-[1100px]">
              <div className="mb-3 flex items-center gap-3">
                <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold leading-none tracking-[-0.01em] text-fg min-[701px]:text-[22px]">{title}</h2>
                <a
                  data-trailer-focus
                  href={watchUrl(videoKey)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-text h-11 text-sm"
                >
                  Watch on YouTube
                  <ChevronRight className="-ml-1 size-4" />
                </a>
                <button
                  ref={closeBtn}
                  data-trailer-focus
                  type="button"
                  onClick={closeIt}
                  aria-label="Close trailer"
                  className="btn btn-text btn-circle size-11 text-fg"
                >
                  <Close className="size-5" />
                </button>
              </div>
              <div className="aspect-video w-full overflow-hidden rounded-2xl border border-line-2 bg-black shadow-[0_0_90px_-24px_var(--accent,#ff4d7d),0_30px_70px_-20px_rgb(0_0_0/0.85)]">
                <iframe
                  src={embedUrl(videoKey)}
                  title={`Trailer: ${title}`}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="size-full"
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
