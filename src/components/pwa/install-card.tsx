"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { canPromptInstall, isIOSSafari, isStandalone, promptInstall, subscribeInstall } from "@/lib/push-client";

/** The iOS "Share" glyph (square with an arrow up) and "Add to Home Screen" (square with a plus), tiny, for the steps. */
function ShareGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="inline size-[18px] align-[-4px] text-accent" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15V3.5M8.2 7.2 12 3.5l3.8 3.7M7 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-1" />
    </svg>
  );
}
function PlusGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="inline size-[18px] align-[-4px] text-accent" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  );
}

/** The iOS steps, reused by the install card and the push switch ("Install the app first on iPhone"). */
export function IOSInstallSteps({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[14px] leading-[1.55] text-fg-2 ${className}`}>
      Tap <ShareGlyph /> <b className="font-semibold text-fg">Share</b> in Safari, then <PlusGlyph /> <b className="font-semibold text-fg">Add to Home Screen</b>. Open Matinee from your Home Screen to turn on push notifications.
    </p>
  );
}

const DISMISS_PREFIX = "matinee:install-dismissed:";
const outline = "hit press inline-flex h-9 shrink-0 items-center rounded-full border border-line-3 px-4 text-sm font-medium text-fg transition-colors hover:border-fg-3 disabled:opacity-60";

/**
 * "Install Matinee": Chromium's Install app button (beforeinstallprompt) or, on iPhone / iPad Safari, the Share → Add to Home Screen steps.
 * Shown only when installing is possible and the app isn't already installed (standalone), and until dismissed (remembered per place, `where`).
 */
export function InstallCard({ where, className = "" }: { where: "settings" | "library"; className?: string }) {
  const [ready, setReady] = useState(false);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);
  const canPrompt = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false);
  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_PREFIX + where) !== null;
    } catch {
      /* storage blocked: show it */
    }
    /* eslint-disable react-hooks/set-state-in-effect -- the user agent, display mode and localStorage only exist in the browser */
    setIos(isIOSSafari(navigator.userAgent, navigator.maxTouchPoints));
    setHidden(dismissed || isStandalone());
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [where]);
  if (!ready || hidden || (!ios && !canPrompt)) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_PREFIX + where, String(Date.now()));
    } catch {
      /* ignore */
    }
    setHidden(true);
  };
  return (
    <div className={`flex items-start gap-4 border-y border-line py-4 ${className}`}>
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] font-semibold leading-snug">Install Matinee</h3>
        {ios ? (
          <IOSInstallSteps className="mt-1" />
        ) : (
          <>
            <p className="mt-1 text-[14px] leading-[1.55] text-fg-2">Add it to your home screen or desktop. It opens like an app, with its own icon, and can send you push notifications.</p>
            <button type="button" onClick={() => void promptInstall().then((r) => r === "accepted" && setHidden(true))} className={`${outline} mt-3`}>
              Install app
            </button>
          </>
        )}
      </div>
      <button type="button" onClick={dismiss} aria-label="Hide this" className="hit press -mr-1 shrink-0 rounded-full px-2 py-1 text-[13px] text-fg-3 transition-colors hover:text-fg">
        Hide
      </button>
    </div>
  );
}
