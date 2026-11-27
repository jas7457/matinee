"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { approveLinkAction, lookupLinkAction } from "@/app/link-actions";

type Step = { kind: "enter" } | { kind: "confirm"; device: string; name: string } | { kind: "done" };

/** /link, signed in: type the app's code → "Sign in the Matinee app on this iPhone as <name>?" → approve. */
export function LinkForm({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [step, setStep] = useState<Step>({ kind: "enter" });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  // Opened from the app with the code in the URL (/link?code=…): look it up right away, so the person only sees "Sign in the Matinee app on this iPhone as <name>?".
  const prefilled = useRef(false);
  useEffect(() => {
    if (!initialCode || prefilled.current) return;
    prefilled.current = true;
    run(async () => {
      const r = await lookupLinkAction(initialCode);
      if (r.ok) setStep({ kind: "confirm", device: r.device, name: r.name });
      else setError(r.error);
    });
  }, [initialCode]);

  if (step.kind === "done") {
    return (
      <>
        <p className="mx-auto mt-2.5 max-w-[34ch] text-[15px] leading-snug text-fg-2">Done. Go back to the Matinee app: it signs in on its own in a moment.</p>
      </>
    );
  }

  if (step.kind === "confirm") {
    return (
      <div className="mt-2.5 grid gap-5">
        <p className="mx-auto max-w-[34ch] text-[15px] leading-snug text-fg-2">
          Sign in the Matinee app on this {step.device} as <span className="text-fg">{step.name}</span>?
        </p>
        <p className="mx-auto max-w-[36ch] text-[13px] leading-relaxed text-fg-3">Only continue if you just asked the app for this code. If someone else sent it to you, don’t.</p>
        {error && <p role="alert" className="text-sm text-[#ff8a8a]">{error}</p>}
        <div className="grid gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(async () => {
                setError(null);
                const r = await approveLinkAction(code);
                if (r.ok) setStep({ kind: "done" });
                else setError(r.error);
              })
            }
            className="btn btn-primary h-11 w-full justify-center disabled:opacity-50"
          >
            {pending ? "Signing in…" : "Sign in the app"}
          </button>
          <button type="button" className="btn btn-text justify-center" onClick={() => (setStep({ kind: "enter" }), setError(null))}>
            Not me
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="mt-2.5 grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || !code.trim()) return;
        run(async () => {
          setError(null);
          const r = await lookupLinkAction(code);
          if (r.ok) setStep({ kind: "confirm", device: r.device, name: r.name });
          else setError(r.error);
        });
      }}
    >
      <p className="mx-auto max-w-[34ch] text-[15px] leading-snug text-fg-2">Type the code the app shows.</p>
      <input
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        maxLength={12}
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        autoFocus
        aria-label="Code from the app"
        placeholder="ABCD-EFGH"
        className="num h-12 w-full rounded-xl border border-line-2 bg-bg px-3.5 text-center text-[22px] tracking-[0.12em] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
      />
      {error && <p role="alert" className="text-sm text-[#ff8a8a]">{error}</p>}
      <button type="submit" disabled={pending || !code.trim()} className="btn btn-primary h-11 w-full justify-center disabled:opacity-50">
        {pending ? "Checking…" : "Continue"}
      </button>
    </form>
  );
}
