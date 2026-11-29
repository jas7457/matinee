"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteListAction, leaveListAction } from "@/app/list-actions";
import { ConfirmDialog } from "../dialog";
import { Ellipsis, Trash, LogOut } from "../icons";
import { FloatingMenu, MENU_ROW } from "./floating-menu";

/**
 * The "…" of a list (the list page's action bar and each row of the Library's Lists section): the owner gets **Delete list**, a collaborator
 * or an invited friend gets **Leave list**, always behind a confirmation. Who may do it is decided on the server (owner only deletes, anyone
 * on the list can leave); this only decides what to offer. `after`: where to go once it's done ("library" leaves the list page; "refresh"
 * just reloads the Library section).
 */
export function ListMenu({ slug, name, kind, after, className = "", children }: { slug: string; name: string; kind: "owner" | "member"; after: "library" | "refresh"; className?: string; children?: React.ReactNode }) {
  const router = useRouter();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "leave" | null>(null);
  const owner = kind === "owner";

  const done = () => {
    setConfirm(null);
    if (after === "library") router.push("/library#lists");
    router.refresh();
  };
  const go = async () => {
    const r = owner ? await deleteListAction({ slug }) : await leaveListAction({ slug });
    if (!r.ok) {
      if (!r.signedIn) router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return r.error;
    }
    done();
    return null;
  };

  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={`More for ${name}`}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        className={`hit press grid size-11 place-items-center rounded-full text-fg-2 transition-colors hover:bg-white/10 hover:text-fg active:bg-white/10 min-[701px]:size-10 ${className}`}
      >
        <Ellipsis className="size-5" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} align="right" width={230} label={`More for ${name}`} title={name} onClose={() => setAnchor(null)}>
          {children}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAnchor(null);
              setConfirm(owner ? "delete" : "leave");
            }}
            className={`${MENU_ROW} hover:text-[#ff8a8a]`}
          >
            {owner ? <Trash className="size-4 text-fg-3" /> : <LogOut className="size-4 text-fg-3" />}
            {owner ? "Delete list…" : "Leave list…"}
          </button>
        </FloatingMenu>
      )}
      {confirm === "delete" && (
        <ConfirmDialog
          title="Delete this list?"
          body={
            <>
              <b className="font-semibold text-fg">{name}</b> and everything on it will be deleted for you and for everyone it’s shared with. This can’t be undone.
            </>
          }
          confirmLabel="Delete list"
          destructive
          onConfirm={go}
          onClose={() => setConfirm(null)}
        />
      )}
      {confirm === "leave" && (
        <ConfirmDialog
          title="Leave this list?"
          body={
            <>
              You’ll no longer see <b className="font-semibold text-fg">{name}</b> in your Library. What you added stays on the list. The owner can invite you again, or you can rejoin with the link if it’s open to collaborators.
            </>
          }
          confirmLabel="Leave list"
          destructive
          onConfirm={go}
          onClose={() => setConfirm(null)}
        />
      )}
    </>
  );
}
