"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveSettings } from "@/app/account-actions";

/**
 * Every Settings page with a Save button uses this: it sends ONLY that page's fields (the server leaves the omitted ones as they are, see
 * `settingsInput`), keeps the result, and refreshes the page's data on success.
 */
export function useSettingsSave(payload: () => Record<string, unknown>) {
  const router = useRouter();
  const [saved, setSaved] = useState<"idle" | "saved" | "error">("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  return {
    saved,
    errors,
    pending,
    setErrors,
    dirty: () => setSaved("idle"),
    fail: (message: string) => {
      setErrors({ form: message });
      setSaved("error");
    },
    onSubmit: (e: React.FormEvent) => {
      e.preventDefault();
      start(async () => {
        try {
          const r = await saveSettings(payload());
          if (r.ok) {
            setErrors({});
            setSaved("saved");
            router.refresh();
          } else {
            setErrors("errors" in r ? r.errors : { form: r.error });
            setSaved("error");
          }
        } catch {
          setErrors({ form: "Couldn’t save. Please try again." });
          setSaved("error");
        }
      });
    },
  };
}

/** The page's one filled button, stuck to the bottom of the screen. */
export function SaveBar({ pending, saved, error, savedText = "Saved." }: { pending: boolean; saved: "idle" | "saved" | "error"; error?: string; savedText?: string }) {
  return (
    <div className="above-bottom-bar sticky z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-[rgb(9_13_32/0.86)] py-3.5 backdrop-blur-[16px]">
      <button type="submit" disabled={pending} className="btn btn-primary min-w-[140px] disabled:opacity-60">
        {pending ? "Saving…" : "Save changes"}
      </button>
      {saved === "saved" && <span role="status" className="text-sm text-fg-2">{savedText}</span>}
      {saved === "error" && <span role="alert" className="text-sm text-[#ff8a8a]">{error ?? "Fix the highlighted fields and save again."}</span>}
    </div>
  );
}

export const FIELD_CLS = "h-11 w-full rounded-xl border border-line-2 bg-bg px-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none";
