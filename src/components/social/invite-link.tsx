"use client";

import { useState } from "react";

/** "Your invite link": /u/<handle> on this site, copied to the clipboard. */
export function InviteLink({ handle }: { handle: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-3">
      <span>Invite friends with your link:</span>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(`${window.location.origin}/u/${handle}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            window.prompt("Copy your invite link", `${window.location.origin}/u/${handle}`);
          }
        }}
        className="rounded-full border border-line-3 px-3.5 py-1.5 text-sm font-medium text-fg transition-colors hover:border-fg-3"
      >
        {copied ? "Copied" : `Copy link · /u/${handle}`}
      </button>
    </div>
  );
}
