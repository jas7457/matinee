"use client";

import { useEffect, useRef, useState } from "react";
import { setGlobalPushAction } from "@/app/tv-actions";
import { subscribePushAction } from "@/app/push-actions";
import { isStandalone, pushSupport, registerServiceWorker, subscribeThisDevice } from "@/lib/push-client";
import { enablePush, markPromptShown, promptCopy, promptShown, PUSH_PROMPT_EVENT, shouldShowPrompt, type PushPromptTrigger } from "@/lib/push-prompt";

type Shown = { trigger: PushPromptTrigger; handle?: string };
export type Phase = "asking" | "working" | "done" | "failed";

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * The contextual push prompt (see `src/lib/push-prompt.ts` for the rules): a small non-blocking card at the bottom (above the tab bar on a
 * phone), shown after "Want to watch" or a friend request is sent / accepted, once per device. Mounted once in the root layout; the triggers
 * call `requestPushPrompt`. The action that caused it has already succeeded; nothing here blocks or undoes it. Renders nothing until then.
 */
export function PushPrompt() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [phase, setPhase] = useState<Phase>("asking");
  const busy = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onRequest = (e: Event) => {
      const d = (e as CustomEvent<Shown>).detail;
      if (!d || busy.current) return;
      const support = pushSupport({ ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone: isStandalone(), hasServiceWorker: "serviceWorker" in navigator, hasPushManager: "PushManager" in window, hasNotification: "Notification" in window });
      const store = storage();
      if (!shouldShowPrompt({ permission: "Notification" in window ? Notification.permission : "unsupported", support, shown: promptShown(store) })) return;
      busy.current = true;
      markPromptShown(store); // once: remembered the moment it is shown, whatever happens next
      // A beat after the action, so its own feedback (the shelf button changing) is seen first.
      timer = setTimeout(() => {
        setPhase("asking");
        setShown({ trigger: d.trigger, handle: d.handle });
      }, 500);
    };
    window.addEventListener(PUSH_PROMPT_EVENT, onRequest);
    return () => {
      window.removeEventListener(PUSH_PROMPT_EVENT, onRequest);
      clearTimeout(timer);
    };
  }, []);

  // The confirmation and the failure note go away by themselves.
  useEffect(() => {
    if (phase !== "done" && phase !== "failed") return;
    const t = setTimeout(() => setShown(null), phase === "done" ? 3500 : 6000);
    return () => clearTimeout(t);
  }, [phase]);

  if (!shown) return null;
  const copy = promptCopy(shown.trigger, { handle: shown.handle });
  const turnOn = async () => {
    setPhase("working");
    // The permission dialog has to come straight from this tap.
    const r = await enablePush({
      requestPermission: () => Notification.requestPermission(),
      subscribe: async () => {
        await registerServiceWorker();
        return subscribeThisDevice();
      },
      saveDevice: (sub) => subscribePushAction(sub),
      turnOnGlobal: () => setGlobalPushAction({ enabled: true }),
    });
    if (r === "on") setPhase("done");
    else if (r === "error") setPhase("failed");
    else setShown(null); // said no in the native dialog (or dismissed it): nothing more to say
  };

  return <PushPromptCard copy={copy} phase={phase} onTurnOn={() => void turnOn()} onNotNow={() => setShown(null)} />;
}

/** The card itself (presentational). */
export function PushPromptCard({ copy, phase, onTurnOn, onNotNow }: { copy: { title: string; body: string }; phase: Phase; onTurnOn: () => void; onNotNow: () => void }) {
  return (
    <div role="dialog" aria-label="Notifications" className="fixed inset-x-0 bottom-6 z-[80] mx-auto w-[calc(100%-32px)] max-w-[420px] rounded-2xl border border-line-3 bg-pop p-4 text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)] max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))]">
      {phase === "done" || phase === "failed" ? (
        <p role="status" className="text-sm">
          {phase === "done" ? "Notifications are on. You can change them in Settings → Notifications." : "Couldn’t turn notifications on. You can try again in Settings → Notifications."}
        </p>
      ) : (
        <>
          <p className="text-[15px] font-medium leading-snug">{copy.title}</p>
          <p className="mt-1 text-[13px] leading-snug text-fg-3">{copy.body}</p>
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={onTurnOn} disabled={phase === "working"} className="btn btn-primary disabled:opacity-60">
              Turn on
            </button>
            <button type="button" onClick={onNotNow} disabled={phase === "working"} className="hit press h-11 px-3 text-sm text-fg-3 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg disabled:opacity-60">
              Not now
            </button>
          </div>
        </>
      )}
    </div>
  );
}
