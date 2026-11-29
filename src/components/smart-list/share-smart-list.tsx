"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { inviteViewFriendsAction, uninviteViewFriendAction, viewInviteCandidatesAction, viewInviteesAction } from "@/app/view-actions";
import type { ListPerson } from "@/lib/lists";
import type { SavedView } from "@/lib/saved-views";
import { viewShareInfo, VIEW_VISIBILITY_HINT } from "@/lib/smart-list-access";
import { Dialog } from "../dialog";
import { Check, Copy } from "../icons";
import { InvitedFriends, type InviteApi } from "../lists/invite-friends";
import { VisibilityPicker } from "../lists/list-form";
import type { SavedViewsApi } from "../use-saved-views";

/** The invite box's API for a smart list (`id` is the smart list's, never a user id). */
const viewInviteApi = (id: string): InviteApi => ({
  noun: "smart list",
  candidates: (q, offset) => viewInviteCandidatesAction({ id, q, ...(offset ? { offset } : {}) }),
  invite: (handles) => inviteViewFriendsAction({ id, handles }),
  uninvite: (handle) => uninviteViewFriendAction({ id, handle }),
});

/**
 * Owner's "Share" dialog of a smart list: the same five choices as a list (Private · Specific friends · Friends · Anyone with the link ·
 * Public), the page's link, and the invite box for "Specific friends". A choice applies at once. Viewers see the owner's results (the saved
 * filters; "Follow my services" means the OWNER's services) and can only view. Everything is checked again on the server.
 */
export function ShareSmartList({ view, saved, onClose }: { view: SavedView; saved: SavedViewsApi; onClose: () => void }) {
  const current = saved.views.find((v) => v.id === view.id) ?? view;
  const [error, setError] = useState<string | null>(null);
  const [invited, setInvited] = useState<ListPerson[]>([]);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const api = useMemo(() => viewInviteApi(view.id), [view.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the origin only exists in the browser
    setOrigin(window.location.origin);
  }, []);
  const reload = useCallback(async () => {
    const r = await viewInviteesAction({ id: view.id });
    if (r.ok) setInvited(r.invited);
  }, [view.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the people invited so far come from the server
    if (current.visibility === "invited") void reload();
  }, [current.visibility, reload]);

  const pick = async (visibility: SavedView["visibility"]) => {
    if (visibility === current.visibility) return;
    setError(null);
    const r = await saved.setVisibility(view.id, visibility);
    if (!r.ok) setError(r.error);
  };

  const shared = current.visibility !== "private";
  const url = `${origin}/v/${view.id}`;
  return (
    <Dialog label="Share smart list" title="Share smart list" onClose={onClose} width={520}>
      <div className="space-y-6 pb-2">
        <p className="text-[14px] leading-snug text-fg-2">
          People you share <b className="font-semibold text-fg">{view.name}</b> with see its results as you do: the same filters, and your services where it follows them. They can view it, not change it.
        </p>
        <VisibilityPicker value={current.visibility} onChange={pick} hints={VIEW_VISIBILITY_HINT} disabled={saved.busy} />
        {error && (
          <p role="alert" className="text-sm text-[#ff8a8a]">
            {error}
          </p>
        )}
        {shared && (
          <div>
            <p className="text-[14px] leading-snug text-fg-2">{viewShareInfo(current.visibility)}</p>
            <div className="mt-3 flex items-center gap-2">
              <input ref={input} readOnly value={url} aria-label="Link to this smart list" onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 rounded-xl border border-line-2 bg-bg px-3.5 text-[14px] text-fg-2 shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] focus:border-line-3 focus:outline-none" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                  } catch {
                    input.current?.select();
                    document.execCommand("copy");
                  }
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-line-3 px-5 text-sm font-semibold text-fg transition-colors hover:border-fg-3"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-4" />}
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          </div>
        )}
        {current.visibility === "invited" && (
          <div className="border-t border-line pt-5">
            <InvitedFriends api={api} invited={invited} onChanged={() => void reload()} />
          </div>
        )}
      </div>
    </Dialog>
  );
}
