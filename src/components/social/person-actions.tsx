"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { blockUserAction, cancelRequestAction, muteFriendAction, removeFriendAction, respondToRequestAction, sendFriendRequestAction, unblockUserAction, unmuteFriendAction, type SocialResult } from "@/app/friend-actions";
import type { RelState } from "@/lib/friends";
import { requestPushPrompt } from "@/lib/push-prompt";
import { Check } from "../icons";

const small = "hit press h-9 rounded-full px-3.5 text-sm font-medium transition-colors disabled:opacity-60";
const outline = `${small} border border-line-3 text-fg hover:border-fg-3`;
const filled = `${small} bg-accent font-semibold text-on-accent hover:bg-accent-hi`;
const quiet = "hit press h-9 px-2 text-sm text-fg-3 underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-fg disabled:opacity-60";

/**
 * The friend buttons for one person, by how I'm connected to them: Add friend / Requested · Cancel / Accept · Decline /
 * Friends · Remove. Everything goes through server actions that act as the signed-in user; only the @handle is sent.
 * `primary` makes "Add friend" the page's one filled button (the profile); lists use quieter outlines. `muted` (given only where the
 * viewer can mute: friends) adds **Mute** / a "Muted" badge with **Unmute**: private, they never learn; you stay friends.
 */
export function PersonActions({ handle, state: initial, primary = false, muted: initialMuted }: { handle: string; state: RelState; primary?: boolean; muted?: boolean }) {
  const router = useRouter();
  const [muted, setMuted] = useState(initialMuted ?? false);
  const [state, setState] = useState<RelState | "declined">(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const go = (call: () => Promise<SocialResult<{ state: RelState }>>, after?: (s: RelState) => RelState | "declined", pushTrigger?: "friend_request" | "friend_accept") =>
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
        // Sent a request / accepted one: a good moment to offer alerts (once per device, only when push is possible and undecided).
        if (pushTrigger) requestPushPrompt(pushTrigger, { handle });
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });

  const toggleMute = (on: boolean) =>
    start(async () => {
      setError(null);
      try {
        const r = await (on ? muteFriendAction({ handle }) : unmuteFriendAction({ handle }));
        if (!r.ok) {
          if (!r.signedIn) router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
          else setError(r.error);
          return;
        }
        setMuted(on);
        router.refresh();
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });

  const h = { handle };
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {state === "none" && (
        <button type="button" disabled={pending} onClick={() => go(() => sendFriendRequestAction(h), undefined, "friend_request")} className={primary ? "btn btn-primary" : outline}>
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
          <button type="button" disabled={pending} onClick={() => go(() => respondToRequestAction({ ...h, accept: true }), undefined, "friend_accept")} className={primary ? "btn btn-primary" : filled}>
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
          {initialMuted !== undefined &&
            (muted ? (
              <>
                <span className="rounded-md border border-line-2 px-1.5 py-[3px] text-[11px] font-semibold leading-none text-fg-3">Muted</span>
                <button type="button" disabled={pending} onClick={() => toggleMute(false)} className={quiet}>
                  Unmute
                </button>
              </>
            ) : (
              <button type="button" disabled={pending} title="Hide their activity and reviews from your feed and bell. They won’t know." onClick={() => toggleMute(true)} className={quiet}>
                Mute
              </button>
            ))}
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

/** One row of Settings → Muted friends. */
export function UnmuteButton({ handle }: { handle: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  if (done) return <span className="text-sm text-fg-3">Unmuted</span>;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await unmuteFriendAction({ handle }).catch(() => null);
          if (r?.ok) {
            setDone(true);
            router.refresh();
          }
        })
      }
      className={outline}
    >
      Unmute
    </button>
  );
}
