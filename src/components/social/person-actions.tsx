"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { blockUserAction, cancelRequestAction, removeFriendAction, respondToRequestAction, sendFriendRequestAction, unblockUserAction, type SocialResult } from "@/app/friend-actions";
import type { RelState } from "@/lib/friends";
import { Check } from "../icons";

const small = "h-9 rounded-full px-3.5 text-sm font-medium transition-colors disabled:opacity-60";
const outline = `${small} border border-line-3 text-fg hover:border-fg-3`;
const filled = `${small} bg-accent font-semibold text-on-accent hover:bg-accent-hi`;
const quiet = "h-9 px-2 text-sm text-fg-3 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg disabled:opacity-60";

/**
 * The friend buttons for one person, by how I'm connected to them: Add friend / Requested · Cancel / Accept · Decline /
 * Friends · Remove. Everything goes through server actions that act as the signed-in user; only the @handle is sent.
 * `primary` makes "Add friend" the page's one filled button (the profile); lists use quieter outlines.
 */
export function PersonActions({ handle, state: initial, primary = false }: { handle: string; state: RelState; primary?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<RelState | "declined">(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const go = (call: () => Promise<SocialResult<{ state: RelState }>>, after?: (s: RelState) => RelState | "declined") =>
    start(async () => {
      setError(null);
      try {
        const r = await call();
        if (!r.ok) {
          if (!r.signedIn) router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
          else setError(r.error);
          return;
        }
        setState(after ? after(r.state) : r.state);
        router.refresh();
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });

  const h = { handle };
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {state === "none" && (
        <button type="button" disabled={pending} onClick={() => go(() => sendFriendRequestAction(h))} className={primary ? "btn btn-primary" : outline}>
          {pending ? "Sending…" : "Add friend"}
        </button>
      )}
      {state === "outgoing" && (
        <>
          <span className="px-1 text-sm text-fg-3">Requested</span>
          <button type="button" disabled={pending} onClick={() => go(() => cancelRequestAction(h))} className={quiet}>
            Cancel
          </button>
        </>
      )}
      {state === "incoming" && (
        <>
          <button type="button" disabled={pending} onClick={() => go(() => respondToRequestAction({ ...h, accept: true }))} className={primary ? "btn btn-primary" : filled}>
            Accept
          </button>
          <button type="button" disabled={pending} onClick={() => go(() => respondToRequestAction({ ...h, accept: false }), () => "declined")} className={quiet}>
            Decline
          </button>
        </>
      )}
      {state === "declined" && <span className="px-1 text-sm text-fg-3">Declined</span>}
      {state === "friends" && (
        <>
          <span className="inline-flex items-center gap-1.5 px-1 text-sm text-fg-2">
            <Check className="size-3.5" />
            Friends
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Remove this friend? You’ll stop seeing each other’s shelves and reviews.")) go(() => removeFriendAction(h));
            }}
            className={quiet}
          >
            Remove
          </button>
        </>
      )}
      {error && (
        <span role="alert" className="basis-full text-[13px] text-[#ff8a8a]">
          {error}
        </span>
      )}
    </span>
  );
}

/** "Block" on a profile: asks first, then goes back to Friends (the profile no longer exists for you). */
export function BlockButton({ handle, name }: { handle: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-start">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Block ${name}? You’ll disappear from each other’s search and profiles, and any friendship ends. You can unblock in Settings.`)) return;
          start(async () => {
            const r = await blockUserAction({ handle }).catch(() => null);
            if (r?.ok) {
              router.replace("/friends");
              router.refresh();
            } else setError(r && !r.ok ? r.error : "Something went wrong. Please try again.");
          });
        }}
        className={quiet}
      >
        Block
      </button>
      {error && (
        <span role="alert" className="text-[13px] text-[#ff8a8a]">
          {error}
        </span>
      )}
    </span>
  );
}

/** One row of Settings → Blocked users. */
export function UnblockButton({ handle }: { handle: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  if (done) return <span className="text-sm text-fg-3">Unblocked</span>;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await unblockUserAction({ handle }).catch(() => null);
          if (r?.ok) {
            setDone(true);
            router.refresh();
          }
        })
      }
      className={outline}
    >
      Unblock
    </button>
  );
}
