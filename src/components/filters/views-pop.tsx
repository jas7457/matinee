"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { withoutLabParams } from "@/lib/backdrop-lab";
import type { SavedView } from "@/lib/saved-views";
import { matchesView, MAX_VIEW_NAME, MAX_VIEWS_PER_SCOPE } from "@/lib/view-params";
import { Check, Ellipsis, Plus } from "../icons";
import { useFilters } from "../filters-provider";
import type { SavedViewsApi } from "../use-saved-views";
import { PopBody, PopHead } from "./popover-parts";

const INPUT = "h-10 min-w-0 flex-1 rounded-[11px] border border-line-2 bg-bg px-3 text-[15px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none";
const LINK = "rounded-md py-0.5 text-[13px] text-fg-2 transition-colors hover:text-fg disabled:opacity-50";
const ERROR = "mt-2 text-[13px] leading-snug text-[#ff8a8a]";

/** "Save current filters as a view…" for a signed-out visitor: sign in, come back here and the name field is open. */
export function signInToSaveView() {
  const url = new URL(window.location.href);
  url.searchParams.set("do", "saveview");
  return `/sign-in?next=${encodeURIComponent(withoutLabParams(url.pathname + url.search))}`;
}

/**
 * The Views popover / sheet: saved filter combinations for this page. Click one to show exactly those filters; the one that
 * matches the page right now has a check. Each row has a "⋯" with Rename, Update to current filters and Delete.
 */
export function ViewsPop({ saved, startSaving, onPick, onDeleted }: { saved: SavedViewsApi; startSaving: boolean; onPick: () => void; onDeleted: (v: SavedView) => void }) {
  const f = useFilters();
  const router = useRouter();
  const [saving, setSaving] = useState(startSaving);
  const [name, setName] = useState("");
  const [error, setError] = useState<{ text: string; replace?: SavedView } | null>(null);
  const [row, setRow] = useState<{ id: string; mode: "menu" | "rename"; draft: string; error?: string } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const views = saved.views;

  async function submitSave(replace = false) {
    const r = await saved.save(f.viewScope, name, f.params, replace);
    if (r.ok) {
      setSaving(false);
      setName("");
      setError(null);
    } else if (!r.signedIn) router.push(signInToSaveView());
    else setError({ text: r.error, replace: r.code === "duplicate" ? r.existing : undefined });
  }

  async function submitRename(v: SavedView, draft: string) {
    const r = await saved.rename(v.id, draft);
    if (r.ok) setRow(null);
    else setRow((cur) => (cur ? { ...cur, error: r.error } : cur));
  }

  const full = views.length >= MAX_VIEWS_PER_SCOPE;

  return (
    <>
      <PopHead title="Views" />
      <PopBody className="pt-1">
        {!f.signedIn ? (
          <p className="pb-1 text-[13px] leading-snug text-fg-3">Sign in to save views: a name for the filters you have set now, one tap to bring them back.</p>
        ) : views.length === 0 ? (
          <p className="pb-1 text-[13px] leading-snug text-fg-3">Nothing saved yet. Set the filters you like, then save them as a view.</p>
        ) : (
          <ul ref={list} className="grid gap-0.5">
            {views.map((v) => {
              const on = matchesView(f.params, v.params, f.viewScope);
              const r = row?.id === v.id ? row : null;
              return (
                <li key={v.id} className="group/view">
                  {r?.mode === "rename" ? (
                    <form
                      className="py-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitRename(v, r.draft);
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          autoFocus
                          value={r.draft}
                          maxLength={MAX_VIEW_NAME + 10}
                          aria-label={`Rename ${v.name}`}
                          onChange={(e) => setRow({ ...r, draft: e.target.value, error: undefined })}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              e.preventDefault();
                              e.stopPropagation();
                              setRow({ id: v.id, mode: "menu", draft: "" });
                            }
                          }}
                          className={INPUT}
                        />
                        <button type="submit" disabled={saved.busy} className="h-10 shrink-0 rounded-full bg-fg px-4 text-sm font-semibold text-bg transition-colors hover:bg-fg-2 disabled:opacity-60">
                          Save
                        </button>
                      </div>
                      {r.error && <p role="alert" className={ERROR}>{r.error}</p>}
                    </form>
                  ) : (
                    <>
                      <div className={`flex items-center rounded-[11px] transition-colors hover:bg-s3 ${r ? "bg-s3" : ""}`}>
                        <button
                          type="button"
                          aria-current={on ? "true" : undefined}
                          onClick={() => {
                            f.applyView(v.params);
                            onPick();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pl-2.5 pr-1 text-left text-[15px]"
                        >
                          <span className="grid size-4 shrink-0 place-items-center text-fg">{on && <Check className="size-3.5" />}</span>
                          <span className="truncate">{v.name}</span>
                          {v.params.when === "soon" && <em className="shrink-0 rounded-md border border-line-2 px-1.5 py-1 text-xs font-medium not-italic leading-none text-fg-3">Coming soon</em>}
                        </button>
                        <button
                          type="button"
                          aria-label={`Options for ${v.name}`}
                          aria-expanded={!!r}
                          onClick={() => setRow(r ? null : { id: v.id, mode: "menu", draft: "" })}
                          className={`mr-1 grid size-8 shrink-0 place-items-center rounded-lg text-fg-3 transition-[opacity,color,background-color] hover:bg-white/[0.08] hover:text-fg focus-visible:opacity-100 max-[700px]:opacity-100 [@media(hover:none)]:opacity-100 ${r ? "opacity-100 text-fg" : "opacity-0 group-hover/view:opacity-100"}`}
                        >
                          <Ellipsis className="size-4" />
                        </button>
                      </div>
                      {r && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 pb-1.5 pl-[36px] pt-1">
                          <button type="button" className={LINK} onClick={() => setRow({ id: v.id, mode: "rename", draft: v.name })}>
                            Rename
                          </button>
                          {!on && (
                            <button
                              type="button"
                              className={LINK}
                              disabled={saved.busy}
                              onClick={async () => {
                                const res = await saved.update(v.id, f.params);
                                setRow(res.ok ? null : { ...r, error: res.error });
                              }}
                            >
                              Update to current filters
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${LINK} hover:text-[#ff8a8a]`}
                            disabled={saved.busy}
                            onClick={async () => {
                              const res = await saved.remove(v.id);
                              if (res.ok) {
                                setRow(null);
                                onDeleted(v);
                              } else setRow({ ...r, error: res.error });
                            }}
                          >
                            Delete
                          </button>
                          {r.error && <p role="alert" className={`${ERROR} basis-full`}>{r.error}</p>}
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopBody>
      <div className="flex-none border-t border-line px-[18px] py-2.5">
        {saving && f.signedIn ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitSave();
            }}
          >
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={name}
                maxLength={MAX_VIEW_NAME + 10}
                placeholder="Name, e.g. Netflix 80%+"
                aria-label="View name"
                autoComplete="off"
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setSaving(false);
                    setError(null);
                  }
                }}
                className={INPUT}
              />
              <button type="submit" disabled={saved.busy || !name.trim()} className="h-10 shrink-0 rounded-full bg-fg px-4 text-sm font-semibold text-bg transition-colors hover:bg-fg-2 disabled:opacity-50">
                Save
              </button>
            </div>
            {error && (
              <p role="alert" className={ERROR}>
                {error.text}{" "}
                {error.replace && (
                  <button type="button" disabled={saved.busy} onClick={() => void submitSave(true)} className="font-medium text-fg underline underline-offset-2 hover:text-fg-2">
                    Replace it
                  </button>
                )}
              </p>
            )}
          </form>
        ) : (
          <>
            <button
              type="button"
              disabled={f.signedIn && full}
              onClick={() => (f.signedIn ? setSaving(true) : router.push(signInToSaveView()))}
              className="-mx-2.5 flex w-[calc(100%+20px)] items-center gap-2.5 rounded-[11px] px-2.5 py-2.5 text-left text-[15px] text-fg transition-colors hover:bg-s3 disabled:opacity-50 disabled:hover:bg-transparent"
            >
              <Plus className="size-4" />
              Save current filters as a view…
            </button>
            {f.signedIn && full && <p className="pb-1 text-[13px] text-fg-3">You have {MAX_VIEWS_PER_SCOPE} views, the most this page keeps. Delete one to save another.</p>}
          </>
        )}
      </div>
    </>
  );
}
