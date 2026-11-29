"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveSettings } from "@/app/account-actions";
import { isSettingsDirty, leavesPageOnClick } from "@/lib/settings-dirty";
import { Check } from "../icons";
import { SettingsHeading } from "./settings-section";

type SaveState = "idle" | "saved" | "error";

/**
 * Every Settings page with a Save button uses this. `values` is the page's current form state (exactly the fields it saves): the server
 * gets only those (it leaves the omitted ones as they are, see `settingsInput`). The page is "dirty" while `values` differ from the last
 * saved ones (the values it opened with, then whatever the last successful save sent), so Save is only enabled when there is something to
 * save, and changing a value back makes it clean again. While dirty, leaving the page asks first (`beforeunload` for closing the tab or
 * reloading, and a "Discard changes?" confirm for in-app link clicks; the browser's Back button is not intercepted).
 */
export function useSettingsSave<T extends Record<string, unknown>>(values: T) {
  const router = useRouter();
  const [baseline, setBaseline] = useState(values);
  const [state, setState] = useState<SaveState>("idle");
  const [failedWith, setFailedWith] = useState<T | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const dirty = isSettingsDirty(values, baseline);

  useEffect(() => {
    if (state !== "saved") return;
    const t = setTimeout(() => setState("idle"), 3500);
    return () => clearTimeout(t);
  }, [state]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!a) return;
      const { origin, pathname, search } = window.location;
      const hold = leavesPageOnClick({ href: a.getAttribute("href") ?? "", target: a.getAttribute("target"), download: a.hasAttribute("download") }, e, { origin, pathname, search });
      if (hold && !window.confirm("Discard changes?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return {
    dirty,
    pending,
    errors,
    setErrors,
    /** "saved" only until the next edit (or a few seconds); "error" only while the values are still the ones that failed. */
    saved: (state === "saved" && !dirty ? "saved" : state === "error" && failedWith && !isSettingsDirty(values, failedWith) ? "error" : "idle") as SaveState,
    onSubmit: (e: React.FormEvent) => {
      e.preventDefault();
      if (!dirty || pending) return;
      const sent = values;
      start(async () => {
        const fail = (errs: Record<string, string>) => {
          setErrors(errs);
          setFailedWith(sent);
          setState("error");
        };
        try {
          const r = await saveSettings(sent);
          if (r.ok) {
            setErrors({});
            setBaseline(sent);
            setState("saved");
            router.refresh();
          } else {
            fail("errors" in r ? r.errors : { form: r.error });
          }
        } catch {
          fail({ form: "Couldn’t save. Please try again." });
        }
      });
    },
  };
}

/**
 * The title row of a Settings page that has a form: the H1 on the left, the page's one filled button on the right (same row, phone too).
 * The button submits the form by id (`form=`), is disabled until something changed, says "Saving…" and then "Saved" with a check for a
 * moment; a screen-reader status and a form-level error sit in `aria-live` regions.
 */
export function SettingsHead({ title, formId, save, savedText = "Saved." }: { title: string; formId: string; save: ReturnType<typeof useSettingsSave>; savedText?: string }) {
  const justSaved = save.saved === "saved" && !save.pending;
  return (
    <SettingsHeading
      action={
        <button type="submit" form={formId} disabled={!save.dirty || save.pending} data-testid="settings-save" className={`btn btn-primary h-10 min-w-[132px] px-5 disabled:pointer-events-none ${justSaved ? "" : "disabled:opacity-40"}`}>
          {save.pending ? "Saving…" : justSaved ? (
            <>
              <Check aria-hidden className="size-4" />
              Saved
            </>
          ) : (
            "Save changes"
          )}
        </button>
      }
      below={
        <>
          <span role="status" className="sr-only">{save.pending ? "Saving…" : justSaved ? savedText : ""}</span>
          <div role="alert" className="empty:hidden">
            {save.saved === "error" && <p className="mb-2 text-right text-sm text-[#ff8a8a]">{save.errors.form ?? "Fix the highlighted fields and save again."}</p>}
          </div>
        </>
      }
    >
      {title}
    </SettingsHeading>
  );
}

export const FIELD_CLS = "h-11 w-full rounded-xl border border-line-2 bg-bg px-3.5 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none";
