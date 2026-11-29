"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SavedView } from "@/lib/saved-views";
import { ConfirmDialog } from "../dialog";
import { ArrowDown, ArrowUp, Ellipsis, ListPlus, Pencil, Pin, PinOff, Trash } from "../icons";
import { FloatingMenu, MENU_ROW } from "../lists/floating-menu";
import type { SavedViewsApi } from "../use-saved-views";

/**
 * The "…" of a smart list (its page and each row of Library → Smart lists): Rename, Pin to the filter bar, Move up / down (Library),
 * **Make a list from these…** (a snapshot of the first 100 into a new private list) and Delete (a confirm first). All the rules live on the
 * server (owner only, 3 pinned per page, 100 lists); this only decides what to offer and shows the server's answer through `onError`.
 */
export function SmartListMenu({
  view,
  saved,
  onRename,
  onMove,
  first = false,
  last = false,
  onDeleted,
  onError,
  className = "",
}: {
  view: SavedView;
  saved: SavedViewsApi;
  onRename: () => void;
  /** Library only: the row's neighbours (the page has no order to change). */
  onMove?: (direction: "up" | "down") => void;
  first?: boolean;
  last?: boolean;
  onDeleted: () => void;
  onError: (text: string) => void;
  className?: string;
}) {
  const router = useRouter();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [making, setMaking] = useState(false);
  const close = () => setAnchor(null);

  async function pin() {
    close();
    const r = await saved.pin(view.id, !view.pinned);
    if (!r.ok) onError(r.error);
    else router.refresh();
  }
  async function makeList() {
    close();
    setMaking(true);
    const r = await saved.makeList(view.id);
    setMaking(false);
    if (r.ok) router.push(`/l/${r.slug}`);
    else onError(r.error);
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={`More for ${view.name}`}
        disabled={making}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        className={`hit press grid size-11 place-items-center rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg active:bg-white/10 disabled:opacity-50 min-[701px]:size-10 ${className}`}
      >
        <Ellipsis className="size-5" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} align="right" width={250} label={`More for ${view.name}`} title={view.name} onClose={close}>
          <button
            type="button"
            role="menuitem"
            className={MENU_ROW}
            onClick={() => {
              close();
              onRename();
            }}
          >
            <Pencil className="size-4 text-fg-3" />
            Rename
          </button>
          <button type="button" role="menuitem" className={MENU_ROW} onClick={pin}>
            {view.pinned ? <PinOff className="size-4 text-fg-3" /> : <Pin className="size-4 text-fg-3" />}
            {view.pinned ? "Unpin from the filter bar" : "Pin to the filter bar"}
          </button>
          {onMove && !first && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ROW}
              onClick={() => {
                close();
                onMove("up");
              }}
            >
              <ArrowUp className="size-4 text-fg-3" />
              Move up
            </button>
          )}
          {onMove && !last && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ROW}
              onClick={() => {
                close();
                onMove("down");
              }}
            >
              <ArrowDown className="size-4 text-fg-3" />
              Move down
            </button>
          )}
          <button type="button" role="menuitem" className={MENU_ROW} onClick={makeList}>
            <ListPlus className="size-4 text-fg-3" />
            Make a list from these…
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${MENU_ROW} hover:text-[#ff8a8a]`}
            onClick={() => {
              close();
              setConfirm(true);
            }}
          >
            <Trash className="size-4 text-fg-3" />
            Delete smart list…
          </button>
        </FloatingMenu>
      )}
      {confirm && (
        <ConfirmDialog
          title="Delete this smart list?"
          body={
            <>
              <b className="font-semibold text-fg">{view.name}</b> will be deleted. The titles themselves aren&rsquo;t touched, and you can save the same filters again any time.
            </>
          }
          confirmLabel="Delete smart list"
          destructive
          onConfirm={async () => {
            const r = await saved.remove(view.id);
            if (!r.ok) return r.error;
            setConfirm(false);
            onDeleted();
            return null;
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </>
  );
}
