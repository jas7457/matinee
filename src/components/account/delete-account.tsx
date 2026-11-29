"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteAccount } from "@/app/account-actions";
import { Section } from "./settings-section";

/** Settings → Account → Delete account: a quiet outlined button, then a confirm. Not part of the Save form. */
export function DeleteAccount() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Section title="Delete account" hint="Removes your account, settings, shelves, ratings, reviews, friendships and notifications. This can’t be undone.">
      {confirming ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-sm text-fg-2">Delete everything for good?</span>
          <button
            type="button"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              setError(null);
              try {
                const r = await deleteAccount();
                if (!r.ok) throw new Error(r.error);
                router.replace("/");
                router.refresh();
              } catch {
                setDeleting(false);
                setError("Couldn’t delete the account. Please try again.");
              }
            }}
            className="h-10 rounded-full bg-[#ff5d5d] px-5 text-sm font-semibold text-[#2a0606] transition-colors hover:bg-[#ff7a7a] disabled:opacity-60"
          >
            {deleting ? "Deleting…" : "Yes, delete my account"}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="btn btn-text h-10">
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="h-10 rounded-full border border-line-3 px-5 text-sm font-medium text-fg-2 transition-colors hover:border-[#ff5d5d] hover:text-[#ff8a8a]">
          Delete account…
        </button>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
    </Section>
  );
}
