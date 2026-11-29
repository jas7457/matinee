"use client";

import { useCallback, useState } from "react";
import { deleteViewAction, markViewSeenAction, moveViewAction, pinViewAction, renameViewAction, setViewVisibilityAction, saveViewAction, updateViewAction, type ViewActionResult } from "@/app/view-actions";
import type { SavedView } from "@/lib/saved-views";
import type { ViewScope } from "@/lib/view-params";

const SCOPE_ORDER: Record<ViewScope, number> = { home: 0, theaters: 1, tv: 2 };

/** What identifies a list for this hook: a fresh array with the same lists (a re-render, a refresh) has the same key, so it doesn't reset what the browser changed. */
export const viewsKey = (views: SavedView[]) => views.map((v) => `${v.id}\u0001${v.seenAt}\u0001${v.name}\u0001${v.pinned ? 1 : 0}\u0001${v.visibility}\u0001${JSON.stringify(v.params)}`).join("\u0002");

/**
 * The signed-in user's smart lists (saved views), kept in the browser and updated from what the server answers (the filter popover and
 * Settings both use it). `initial` comes from the server and resets the list whenever a fresh render brings different lists (compared by `viewsKey`, not by array identity).
 * Every call resolves to the server's result so the caller can show its message.
 */
export function useSavedViews(initial: SavedView[]) {
  const key = viewsKey(initial);
  const [state, setState] = useState({ base: key, views: initial });
  let views = state.views;
  if (state.base !== key) {
    views = initial;
    setState({ base: key, views });
  }
  const [busy, setBusy] = useState(false);

  const put = useCallback((view: SavedView) => setState((s) => ({ base: s.base, views: s.views.some((v) => v.id === view.id) ? s.views.map((v) => (v.id === view.id ? view : v)) : [...s.views, view] })), []);

  const call = useCallback(async <T extends object>(fn: () => Promise<ViewActionResult<T>>, onOk: (r: { ok: true } & T) => void): Promise<ViewActionResult<T>> => {
    setBusy(true);
    try {
      const r = await fn();
      if (r.ok) onOk(r);
      return r;
    } catch {
      return { ok: false, signedIn: true, code: "error", error: "Couldn’t save. Please try again." };
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    views,
    busy,
    save: (scope: ViewScope, name: string, params: Record<string, string>, replace = false) => call(() => saveViewAction({ scope, name, params, replace }), (r) => put((r as unknown as { view: SavedView }).view)),
    rename: (id: string, name: string) => call(() => renameViewAction({ id, name }), (r) => put((r as unknown as { view: SavedView }).view)),
    update: (id: string, params: Record<string, string>) => call(() => updateViewAction({ id, params }), (r) => put((r as unknown as { view: SavedView }).view)),
    remove: (id: string) => call(() => deleteViewAction({ id }), () => setState((s) => ({ base: s.base, views: s.views.filter((v) => v.id !== id) }))),
    /** Who can open it (the share box). */
    setVisibility: (id: string, visibility: SavedView["visibility"]) => call(() => setViewVisibilityAction({ id, visibility }), (r) => put((r as unknown as { view: SavedView }).view)),
    pin: (id: string, pinned: boolean) => call(() => pinViewAction({ id, pinned }), (r) => put((r as unknown as { view: SavedView }).view)),
    /** "I looked": the server remembers today. Not busy-flagged: it happens in the background. */
    markSeen: (id: string) => markViewSeenAction({ id }),
    move: (id: string, direction: "up" | "down") =>
      call(
        () => moveViewAction({ id, direction }),
        (r) => {
          const next = (r as unknown as { views: SavedView[] }).views;
          const scope = next[0]?.scope;
          setState((s) => ({ base: s.base, views: [...s.views.filter((v) => v.scope !== scope), ...next].sort((a, b) => SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope]) }));
        },
      ),
  };
}
export type SavedViewsApi = ReturnType<typeof useSavedViews>;
