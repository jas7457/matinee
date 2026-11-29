"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { inviteCandidatesAction, inviteFriendsAction, uninviteFriendAction } from "@/app/list-actions";
import type { InviteCandidate, ListPerson } from "@/lib/lists";
import { Avatar } from "../account/account-menu";
import { Dialog } from "../dialog";
import { Check, Search, UserCheck } from "../icons";

type Failed = { ok: false; error: string };
/** What the invite box talks to: a list's actions, or a smart list's (`noun` is used in the copy). */
export type InviteApi = {
  noun: "list" | "smart list";
  candidates: (q: string, offset?: number) => Promise<{ ok: true; friends: InviteCandidate[]; hasMore: boolean } | Failed>;
  invite: (handles: string[]) => Promise<{ ok: true } | Failed>;
  uninvite: (handle: string) => Promise<{ ok: true } | Failed>;
};

/** The picker's footer line: what invitees can do, or how many are selected. */
export const inviteFooter = (noun: InviteApi["noun"], selected: number) => (selected === 0 ? `They’ll be able to view the ${noun}, not edit it.` : `${selected} selected`);

/** The invite box's API for a normal list. */
export const listInviteApi = (slug: string): InviteApi => ({
  noun: "list",
  candidates: (q, offset) => inviteCandidatesAction({ slug, q, ...(offset ? { offset } : {}) }),
  invite: (handles) => inviteFriendsAction({ slug, handles }),
  uninvite: (handle) => uninviteFriendAction({ slug, handle }),
});

/**
 * Owner's "Specific friends" box: who was invited (each with Remove, which revokes access at once) and "Invite friends", which opens the
 * friend picker. Invited friends can view the list, never edit it. Everything is checked again on the server.
 */
export function InvitedFriends({ api, invited, onChanged }: { api: InviteApi; invited: ListPerson[]; /** After an invite or a removal (the caller may hold the list of people itself). */ onChanged?: () => void }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const remove = async (handle: string) => {
    setRemoving(handle);
    setError(null);
    const r = await api.uninvite(handle);
    setRemoving(null);
    if (!r.ok) return setError(r.error);
    router.refresh();
    onChanged?.();
  };

  return (
    <div className="max-w-[560px]">
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-[var(--heading)]">
          Invited friends <span className="num font-normal text-fg-3">{invited.length}</span>
        </h2>
        <button type="button" onClick={() => setPicking(true)} className="hit press inline-flex h-10 items-center gap-2 rounded-full border border-line-3 px-4 text-sm font-medium text-fg transition-colors hover:border-fg-3">
          <UserCheck className="size-4" />
          Invite friends
        </button>
      </div>
      <p className="mt-1 text-[14px] leading-snug text-fg-2">They can view this {api.noun} but not change it. Remove someone to take their access away.</p>
      {invited.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {invited.map((p) => (
            <li key={p.handle ?? p.name} className="flex min-h-14 items-center gap-3.5 py-2">
              <Avatar name={p.name} image={p.image} className="size-10 text-sm" />
              <span className="min-w-0 flex-1">
                {p.handle ? (
                  <Link href={`/u/${p.handle}`} className="block truncate text-[15px] font-semibold hover:underline">
                    {p.name}
                  </Link>
                ) : (
                  <b className="block truncate text-[15px] font-semibold">{p.name}</b>
                )}
                {p.handle && <span className="block truncate text-[13px] text-fg-3">@{p.handle}</span>}
              </span>
              {p.handle && (
                <button type="button" disabled={removing === p.handle} onClick={() => remove(p.handle!)} className="hit press h-11 shrink-0 px-2 text-sm font-medium text-fg-2 hover:text-[#ff8a8a] disabled:opacity-50">
                  {removing === p.handle ? "Removing…" : "Remove"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {invited.length === 0 && <p className="mt-3 text-[14px] text-fg-3">No one yet: until you invite friends, only you{api.noun === "list" ? " and collaborators" : ""} can see this {api.noun}.</p>}
      {error && (
        <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
      {picking && <FriendPicker api={api} onClose={() => setPicking(false)} onInvited={onChanged} />}
    </div>
  );
}

/** Pick friends to invite: search by name or @handle, tick several, one "Invite N" button. Already invited friends are marked and can't be ticked. */
function FriendPicker({ api, onClose, onInvited }: { api: InviteApi; onClose: () => void; onInvited?: () => void }) {
  const router = useRouter();
  const [friends, setFriends] = useState<InviteCandidate[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState(""); // what the server is searching for (q, debounced)
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Typing searches on the server (friends are paged, so the list in the browser is only a page).
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    let live = true;
    void api.candidates(term).then((r) => {
      if (!live) return;
      if (r.ok) {
        setFriends(r.friends);
        setHasMore(r.hasMore);
      } else {
        setFriends([]);
        setHasMore(false);
        setError(r.error);
      }
    });
    return () => {
      live = false;
    };
  }, [api, term]);

  const more = async () => {
    setLoadingMore(true);
    const r = await api.candidates(term, friends?.length ?? 0);
    setLoadingMore(false);
    if (!r.ok) return setError(r.error);
    setFriends((f) => [...(f ?? []), ...r.friends.filter((x) => !(f ?? []).some((y) => y.handle === x.handle))]);
    setHasMore(r.hasMore);
  };

  const shown = friends ?? [];
  const toggle = (h: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(h)) n.delete(h);
      else n.add(h);
      return n;
    });

  const invite = async () => {
    setBusy(true);
    setError(null);
    const r = await api.invite([...picked]);
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    router.refresh();
    onInvited?.();
    onClose();
  };

  return (
    <Dialog
      label={`Invite friends to this ${api.noun}`}
      title="Invite friends"
      onClose={onClose}
      width={460}
      footer={
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-[13px] text-fg-3">{inviteFooter(api.noun, picked.size)}</p>
          <button type="button" onClick={invite} disabled={busy || picked.size === 0} className="btn btn-primary disabled:opacity-50 max-[700px]:h-12">
            {busy ? "Inviting…" : picked.size > 0 ? `Invite ${picked.size}` : "Invite"}
          </button>
        </div>
      }
    >
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search your friends"
          placeholder="Search your friends…"
          maxLength={60}
          className="h-11 w-full rounded-xl border border-line-2 bg-bg pl-10 pr-3 text-[16px] text-fg shadow-[inset_0_1px_3px_rgb(0_0_0/0.4)] placeholder:text-fg-3 focus:border-line-3 focus:outline-none"
        />
      </div>
      {error && (
        <p role="alert" className="mb-2 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
      {friends === null ? (
        <p className="py-6 text-center text-sm text-fg-3">Loading your friends…</p>
      ) : friends.length === 0 && term ? (
        <p className="py-6 text-center text-sm text-fg-3">No friends match “{term}”.</p>
      ) : friends.length === 0 ? (
        <p className="py-6 text-center text-[14px] leading-snug text-fg-2">
          You don’t have any friends on Matinee yet. <Link href="/friends" className="text-fg underline">Add some</Link>, then invite them here.
        </p>
      ) : (
        <ul aria-label="Your friends" className="divide-y divide-line border-y border-line">
          {shown.map((f) => {
            const on = picked.has(f.handle);
            return (
              <li key={f.handle}>
                <button type="button" role="checkbox" aria-checked={f.invited || on} disabled={f.invited} onClick={() => toggle(f.handle)} className="hit flex min-h-14 w-full items-center gap-3.5 py-2 text-left disabled:opacity-60">
                  <Avatar name={f.name} image={f.image} className="size-10 text-sm" />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[15px] font-semibold">{f.name}</b>
                    <span className="block truncate text-[13px] text-fg-3">@{f.handle}</span>
                  </span>
                  {f.invited ? (
                    <span className="shrink-0 text-[13px] text-fg-3">Invited</span>
                  ) : (
                    <i className={`grid size-6 shrink-0 place-items-center rounded-full border not-italic transition-colors ${on ? "border-accent bg-accent text-[var(--on-accent)]" : "border-line-3"}`}>{on && <Check className="size-3.5" />}</i>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && (
        <button type="button" onClick={more} disabled={loadingMore} className="hit press mt-2 h-11 w-full text-sm font-medium text-fg-2 hover:text-fg disabled:opacity-50">
          {loadingMore ? "Loading…" : "Show more"}
        </button>
      )}
    </Dialog>
  );
}
