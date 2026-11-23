"use client";

import { useEffect, useId, useRef, useState } from "react";
import { checkHandleAction } from "@/app/account-actions";
import { HANDLE_HINT, HANDLE_RE } from "@/lib/validation";
import { Check, Close } from "../icons";

/** What the field knows about the typed username. `ok` = it can be saved. */
export type HandleState =
  | { kind: "idle" | "checking" }
  | { kind: "ok"; mine: boolean }
  | { kind: "bad"; message: string };

const clean = (s: string) => s.trim().toLowerCase().replace(/^@/, "");

/**
 * The @username input with a live availability check: format first (instantly, no request), then the server
 * (debounced, stale answers ignored). The server checks again on save; this is only for feedback while typing.
 */
export function HandleField({
  value,
  current,
  onChange,
  onState,
  serverError,
  label = "Username",
  autoFocus = false,
}: {
  value: string;
  /** The user's handle now: no request needed while the field still shows it. */
  current?: string;
  onChange: (v: string) => void;
  onState?: (s: HandleState) => void;
  /** An error from the last save (shown until the value changes). */
  serverError?: string;
  label?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [state, setState] = useState<HandleState>({ kind: "idle" });
  const seq = useRef(0);
  const h = clean(value);

  useEffect(() => {
    const n = ++seq.current;
    const set = (s: HandleState) => {
      if (n !== seq.current) return;
      setState(s);
      onState?.(s);
    };
    if (!HANDLE_RE.test(h)) {
      set(h ? { kind: "bad", message: HANDLE_HINT } : { kind: "idle" });
      return;
    }
    if (h === current) {
      set({ kind: "ok", mine: true });
      return;
    }
    set({ kind: "checking" });
    const t = setTimeout(async () => {
      try {
        const r = await checkHandleAction(h);
        if (!("status" in r)) set({ kind: "bad", message: r.error });
        else if ("message" in r) set({ kind: "bad", message: r.message });
        else set({ kind: "ok", mine: r.status === "yours" });
      } catch {
        set({ kind: "idle" }); // offline etc.: let Save decide
      }
    }, 300);
    return () => clearTimeout(t);
    // onState is a setter from the parent; re-running on its identity would re-check for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h, current]);

  const error = serverError ?? (state.kind === "bad" ? state.message : null);
  const ok = !serverError && state.kind === "ok";
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1.5 block text-[13px] text-fg-3">{label}</span>
      <span className="relative block">
        <span aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-3">@</span>
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s/g, ""))}
          maxLength={21}
          required
          autoFocus={autoFocus}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={`${id}-status`}
          className="h-11 w-full rounded-xl border border-line-2 bg-bg pl-8 pr-10 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
        />
        <span aria-hidden className="absolute right-3.5 top-1/2 -translate-y-1/2">
          {state.kind === "checking" && !serverError ? (
            <span className="block size-4 animate-spin rounded-full border-2 border-fg-3/40 border-t-fg-2" />
          ) : ok ? (
            <Check className="size-4 text-[#5ad38c]" />
          ) : error ? (
            <Close className="size-4 text-[#ff8a8a]" />
          ) : null}
        </span>
      </span>
      <span id={`${id}-status`} role="status" aria-live="polite" className={`mt-1.5 block text-[13px] ${error ? "text-[#ff8a8a]" : ok ? "text-[#5ad38c]" : "text-fg-3"}`}>
        {error ?? (ok ? (state.mine ? `@${h} is your username` : `@${h} is available`) : state.kind === "checking" ? "Checking…" : HANDLE_HINT)}
      </span>
    </label>
  );
}
