"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { SCORE_FILTER_HIDDEN_TEXT } from "@/lib/hide-ratings";
import type { SavedView } from "@/lib/saved-views";
import { SCOPE_LABEL, shortDay } from "@/lib/smart-list";
import { MAX_VIEW_NAME } from "@/lib/view-params";
import { SaveSmartListForm, useSaveParams } from "../filters/save-smart-list";
import { useFilters } from "../filters-provider";
import { ChevronLeft } from "../icons";
import { VisibilityBadge } from "../lists/list-ui";
import { useSavedViews, type SavedViewsApi } from "../use-saved-views";
import { NewSinceContext } from "./new-since";
import { SmartListMenu } from "./smart-list-menu";

/** A visit counts as "looked" once the page has been on screen this long. */
const SEEN_AFTER_MS = 3000;

type Ctx = { saved: SavedViewsApi; view: SavedView; since: string | null; clearNew: () => void };
const SmartListCtx = createContext<Ctx | null>(null);
const useSmartList = () => {
  const c = useContext(SmartListCtx);
  if (!c) throw new Error("outside <SmartListProvider>");
  return c;
};

/**
 * Wraps a smart list's page (inside the filter provider). Holds the list as the browser edits it, takes `since` for this visit from the filter provider, and records
 * the visit: **by a server action after the page has been visible a moment, never by rendering it** (a page view writes nothing).
 * `fresh` titles stay flagged "New" for the whole visit; "Mark as seen" clears the flags at once.
 */
export function SmartListProvider({ viewId, children }: { viewId: string; children: ReactNode }) {
  const f = useFilters();
  const saved = useSavedViews(f.views);
  const view = saved.views.find((v) => v.id === viewId) ?? f.smartList!.view;
  // The day "New" is measured from, kept by the filter provider for the whole visit (an edit carries it in the URL), so the chips and the header agree.
  const kept = f.when === "soon" ? null : f.smartList!.visit;
  const marked = useRef(false);

  const mark = () => {
    if (marked.current) return;
    marked.current = true;
    void saved.markSeen(viewId);
  };
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (t || marked.current) return;
      t = setTimeout(mark, SEEN_AFTER_MS);
    };
    const onVis = () => {
      if (document.visibilityState === "visible") arm();
      else if (t) {
        clearTimeout(t);
        t = undefined;
      }
    };
    if (document.visibilityState === "visible") arm();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (t) clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- armed once per page view; `mark` only touches refs and a stable action
  }, [viewId]);

  return (
    <SmartListCtx.Provider
      value={{
        saved,
        view,
        since: kept,
        clearNew: () => {
          f.smartList!.endVisit();
          marked.current = false;
          mark();
        },
      }}
    >
      <NewSinceContext.Provider value={kept}>{children}</NewSinceContext.Provider>
    </SmartListCtx.Provider>
  );
}

const unit = (scope: string, n: number) => (scope === "tv" ? (n === 1 ? "show" : "shows") : n === 1 ? "movie" : "movies");

/** Title, "419 titles · 2 new since Nov 15", and the "…" menu. The filter bar under it is the editor. */
export function SmartListHead({ fresh, scoreRulesHidden = false }: { fresh: number; /** "Hide ratings" is on and the list has a score rule: it is ignored here. */ scoreRulesHidden?: boolean }) {
  const f = useFilters();
  const router = useRouter();
  const { saved, view, since, clearNew } = useSmartList();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function rename(name: string) {
    const r = await saved.rename(view.id, name);
    // The new name comes back through `saved` (no refresh: that would drop this visit's "New").
    if (r.ok) {
      setRenaming(null);
      setError(null);
    } else setError(r.error);
  }

  return (
    <div className="wrap pb-1 pt-4 min-[701px]:pt-5">
      <Link href="/library#smart-lists" className="hit press -ml-1 inline-flex items-center gap-1 rounded-lg px-1 text-[13px] text-fg-3 transition-colors hover:text-fg-2">
        <ChevronLeft className="size-3.5" />
        Smart lists · {SCOPE_LABEL[view.scope]}
      </Link>
      <div className="mt-1 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {renaming !== null ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void rename(renaming);
              }}
              className="flex max-w-[460px] items-center gap-2"
            >
              <input
                autoFocus
                value={renaming}
                maxLength={MAX_VIEW_NAME + 10}
                aria-label="Smart list name"
                onChange={(e) => {
                  setRenaming(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenaming(null);
                }}
                className="h-11 min-w-0 flex-1 rounded-[11px] border border-line-2 bg-bg px-3 text-[20px] font-semibold text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none"
              />
              <button type="submit" disabled={saved.busy} className="btn btn-primary h-11 px-4 disabled:opacity-60">
                Save
              </button>
            </form>
          ) : (
            <h1 className="truncate text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[36px]">{view.name}</h1>
          )}
          {error && (
            <p role="alert" className="mt-1.5 text-[13px] text-[#ff8a8a]">
              {error}
            </p>
          )}
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-fg-3">
            <span>
              <b className="num font-semibold text-fg-2">{f.total}</b> {unit(f.scope, f.total)}
            </span>
            {view.visibility !== "private" && <span className="text-[13px]"><VisibilityBadge v={view.visibility} /></span>}
            {scoreRulesHidden && <span className="text-[13px]">{SCORE_FILTER_HIDDEN_TEXT}</span>}
            {fresh > 0 && since && (
              <>
                <span className="num rounded-full bg-accent-2/[0.16] px-2.5 py-[3px] text-[12px] font-bold leading-none text-accent-2">
                  {fresh} new since {shortDay(since)}
                </span>
                <button type="button" onClick={clearNew} className="hit press rounded-lg px-1 text-[13px] font-medium text-fg-2 transition-colors hover:text-fg">
                  Mark as seen
                </button>
              </>
            )}
          </p>
        </div>
        <SmartListMenu
          view={view}
          saved={saved}
          onRename={() => setRenaming(view.name)}
          onDeleted={() => router.push("/library#smart-lists")}
          onError={setError}
          className="-mr-2 bg-white/[0.07]"
        />
      </div>
    </div>
  );
}

/**
 * Shown once the filters on screen differ from the saved list: **Save changes** (overwrites the list), **Save as new…** (a second list; the
 * first stays as it was) and **Revert**. Replaces the old, hidden "Update to current filters".
 */
export function EditedBar() {
  const f = useFilters();
  const router = useRouter();
  const pathname = usePathname();
  const { saved, view } = useSmartList();
  const { params } = useSaveParams(view.params.services === "mine");
  const [asNew, setAsNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!f.smartList?.edited) return null;

  async function save() {
    // Spoiler-free: the sort on screen is what gets saved ("newest" written out, so choosing it moves a list off a score sort the owner can't see).
    const r = await saved.update(view.id, f.hideRatings ? { ...params, sort: params.sort ?? "newest" } : params);
    if (!r.ok) return setError(r.error);
    setError(null);
    // The list now means something else: this visit's "New" flags end with the old meaning.
    f.smartList?.endVisit();
    router.replace(pathname, { scroll: false });
    router.refresh();
  }

  return (
    <div className="wrap">
      <div role="status" className="mt-3 rounded-2xl border border-line-2 bg-white/[0.06] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <b className="font-semibold">Edited</b>
          <span className="text-fg-3">
            <span className="num">{f.total}</span> {unit(f.scope, f.total)}
          </span>
          <div className="flex w-full items-center justify-end gap-1 min-[701px]:ml-auto min-[701px]:w-auto min-[701px]:gap-2">
            <button type="button" onClick={f.reset} className="hit press h-9 rounded-full px-3 font-medium text-fg-2 transition-colors hover:text-fg">
              Revert
            </button>
            <button type="button" onClick={() => setAsNew((x) => !x)} className="hit press h-9 whitespace-nowrap rounded-full px-3 font-medium text-fg-2 transition-colors hover:text-fg">
              Save as new…
            </button>
            <button type="button" onClick={save} disabled={saved.busy} className="btn btn-primary h-9 whitespace-nowrap px-4 text-sm disabled:opacity-60">
              Save changes
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="pt-1.5 text-[13px] text-[#ff8a8a]">
            {error}
          </p>
        )}
        {asNew && (
          <div className="mt-2 max-w-[520px] border-t border-line pt-3">
            <SaveSmartListForm
              inline
              saved={saved}
              scope={view.scope}
              initialMine={view.params.services === "mine"}
              onCancel={() => setAsNew(false)}
              onSaved={(v) => router.push(`/v/${v.id}`)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
