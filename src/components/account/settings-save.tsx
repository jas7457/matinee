"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveSettings } from "@/app/account-actions";
import { confirmLeave, isRendered, isSettingsDirty, leavesPageOnClick, makeLeaveGuard, setLeaveGuard } from "@/lib/settings-dirty";
import { Check } from "../icons";
import { SettingsHeading } from "./settings-section";

type SaveState = "idle" | "saved" | "error";

/**
 * Every Settings page with a Save button uses this. `values` is the page's current form state (exactly the fields it saves): the server
 * gets only those (it leaves the omitted ones as they are, see `settingsInput`). The page is "dirty" while `values` differ from the last
 * saved ones (the values it opened with, then whatever the last successful save sent), so Save is only enabled when there is something to
 * save, and changing a value back makes it clean again. While dirty, leaving the page asks first (`beforeunload` for closing the tab or
 * reloading, and a "Discard changes?" confirm for in-app link clicks and for the router-driven exits that are not link clicks, which ask
 * through `confirmLeave()`: the installed app's ‹ Back and Enter in the header search; the browser's own Back button is not intercepted).
 * The prompts only appear while the form is on screen: `/settings` on a phone hides the Account form behind the list, and nobody can be
 * asked about edits they can't see (the Save button has no client rects then). `onSaved(sent)` runs after a successful save.
 */
export function useSettingsSave<T extends Record<string, unknown>>(values: T, opts?: { onSaved?: (sent: T) => void }) {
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
    // The page's Save button (one per page) tells whether the form is on screen: no client rects when it sits under display:none.
    const visible = () => isRendered(document.querySelector("[data-settings-save]"));
    const guard = makeLeaveGuard(visible, () => window.confirm("Discard changes?"));
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!visible()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!a) return;
      const { origin, pathname, search } = window.location;
      const hold = leavesPageOnClick({ href: a.getAttribute("href") ?? "", target: a.getAttribute("target"), download: a.hasAttribute("download") }, e, { origin, pathname, search });
      if (hold && !confirmLeave()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    // Capture phase on purpose: it must run before Next's <Link> handler starts the navigation (see `leavesPageOnClick` on defaultPrevented).
    document.addEventListener("click", onClick, true);
    setLeaveGuard(guard);
    return () => {
      setLeaveGuard(null);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return {
    dirty,
    pending,
    errors,
    setErrors,
    /** Drop one field's server error (it was about the old value). */
    clearError: (field: string) =>
      setErrors((cur) => {
        const next = { ...cur };
        delete next[field];
        return next;
      }),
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
            opts?.onSaved?.(sent);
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
 * The button submits the form by id (`form=`), is `aria-disabled` (not `disabled`: it keeps keyboard focus through a save, and says why) until
 * something changed, says "Saving…" and then "Saved" with a check for a moment, always the same 144 × 44px so the title row never reflows;
 * a screen-reader status and a form-level error sit in `aria-live` regions.
 */
export function SettingsHead({ title, formId, save, savedText = "Saved." }: { title: string; formId: string; save: ReturnType<typeof useSettingsSave>; savedText?: string }) {
  const justSaved = save.saved === "saved" && !save.pending;
  return (
    <SettingsHeading
      action={
        <>
          <button
            type="submit"
            form={formId}
            aria-disabled={!save.dirty || save.pending ? "true" : undefined}
            aria-describedby={save.dirty ? undefined : `${formId}-save-hint`}
            data-testid="settings-save"
            data-settings-save=""
            className={`btn btn-primary w-[144px] shrink-0 px-3 aria-disabled:pointer-events-none ${justSaved ? "" : "aria-disabled:opacity-40"}`}
          >
            {save.pending ? "Saving…" : justSaved ? (
              <>
                <Check aria-hidden className="size-4" />
                Saved
              </>
            ) : (
              "Save changes"
            )}
          </button>
          {!save.dirty && <span id={`${formId}-save-hint`} className="sr-only">No changes to save</span>}
        </>
      }
      below={
        <>
          <span role="status" className="sr-only">{save.pending ? "Saving…" : justSaved ? savedText : ""}</span>
          <div role="alert">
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
