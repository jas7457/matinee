"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Phase = "closed" | "starting" | "waiting" | "expired" | "error";

const POLL_MS = 3000;
const post = (path: string) => fetch(`/api/auth/app-link/${path}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" });

/**
 * A quiet fallback for the installed app: "Trouble signing in? Sign in with Safari instead". Shows a short code; the person opens /link in Safari
 * (where Google works normally), signs in, types the code and approves; this screen notices and finishes sign-in here, in the app (its own session
 * cookie). Rules and server side: src/lib/app-link.ts. `autoOpen` opens it by itself (sign-in in the app didn't produce a session).
 */
export function AppLinkFallback({ next, autoOpen }: { next: string; autoOpen: boolean }) {
  const [phase, setPhase] = useState<Phase>("closed");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const autoOpened = useRef(false);

  const start = useCallback(async () => {
    setPhase("starting");
    setMessage(null);
    try {
      const r = await post("start");
      if (r.status === 429) {
        setMessage("Too many tries. Please wait a minute.");
        setPhase("error");
        return;
      }
      if (!r.ok) throw new Error("start failed");
      const j = (await r.json()) as { code?: string };
      if (!j.code) throw new Error("no code");
      setCode(j.code);
      setPhase("waiting");
    } catch {
      setMessage("Couldn’t start. Please try again.");
      setPhase("error");
    }
  }, []);

  useEffect(() => {
    if (autoOpen && !autoOpened.current) {
      autoOpened.current = true; // once: closing it again must stay closed
      void start();
    }
  }, [autoOpen, start]);

  // While a code is showing: ask every few seconds, and right away when the app comes back to the front (after the Safari round trip).
  useEffect(() => {
    if (phase !== "waiting") return;
    let stopped = false;
    let inFlight = false;
    const check = async () => {
      if (inFlight || stopped) return; // focus + visibilitychange arrive together
      inFlight = true;
      try {
        const r = await post("claim");
        if (stopped || !r.ok) return;
        const j = (await r.json()) as { status?: string };
        if (j.status === "approved") {
          stopped = true;
          window.location.replace(`/welcome?next=${encodeURIComponent(next)}`);
        } else if (j.status === "expired" || j.status === "gone") {
          stopped = true;
          setPhase("expired");
        }
      } catch {
        /* offline for a moment: the next tick tries again */
      } finally {
        inFlight = false;
      }
    };
    const id = window.setInterval(check, POLL_MS);
    const onShow = () => document.visibilityState !== "hidden" && void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [phase, next]);

  const cancel = () => {
    void post("cancel").catch(() => {});
    setPhase("closed");
    setCode("");
  };

  if (phase === "closed") {
    return (
      <button type="button" onClick={() => void start()} className="mx-auto mt-5 block text-[13px] text-fg-3 underline-offset-4 hover:text-fg-2 hover:underline">
        Trouble signing in? Sign in with Safari instead
      </button>
    );
  }

  const host = typeof window === "undefined" ? "" : window.location.host;
  return (
    <div className="mt-6 grid gap-3 border-t border-line pt-5 text-left text-[14px] leading-snug text-fg-2" aria-live="polite">
      <h2 className="text-[15px] font-semibold text-fg">Sign in with Safari instead</h2>
      {phase === "starting" && <p>Getting a code…</p>}
      {(phase === "error" || phase === "expired") && (
        <>
          <p role="alert">{phase === "expired" ? "That code expired." : message}</p>
          <div className="flex gap-4">
            <button type="button" className="btn btn-text" onClick={() => void start()}>
              {phase === "expired" ? "Get a new code" : "Try again"}
            </button>
            <button type="button" className="btn btn-text" onClick={cancel}>
              Close
            </button>
          </div>
        </>
      )}
      {phase === "waiting" && (
        <>
          <p>
            1. Open <span className="text-fg">Safari</span> and go to <span className="text-fg">{host}/link</span>.{" "}
            <button
              type="button"
              className="text-fg underline underline-offset-4"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(`${window.location.origin}/link?code=${code}`)
                  .then(() => setCopied(true))
                  .catch(() => {});
              }}
            >
              {copied ? "Copied" : "Copy link"}
            </button>
          </p>
          <p>2. Sign in there, then enter this code:</p>
          <p className="num select-all text-center text-[28px] font-semibold tracking-[0.12em] text-fg">{code}</p>
          <p className="text-[13px] text-fg-3">This screen signs in by itself once you approve it in Safari. The code works once and expires in 10 minutes.</p>
          <button type="button" className="btn btn-text self-start" onClick={cancel}>
            Cancel
          </button>
        </>
      )}
    </div>
  );
}
