"use client";

import Link from "next/link";
import { useState } from "react";
import { unmarkNotInterestedAction } from "@/app/account-actions";
import type { NotInterestedItem } from "@/lib/not-interested";

const IMG = "https://image.tmdb.org/t/p";
const keyOf = (i: Pick<NotInterestedItem, "mediaType" | "tmdbId">) => `${i.mediaType}-${i.tmdbId}`;
/** "Nov 28", with the year only when it isn't this year (a phone has little room). */
const dateText = (iso: string) => {
  const d = new Date(iso);
  const tz = { timeZone: "America/New_York" } as const;
  const thisYear = d.toLocaleDateString("en-US", { year: "numeric", ...tz }) === new Date().toLocaleDateString("en-US", { year: "numeric", ...tz });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }), ...tz });
};

/** Library → Not interested: every title the viewer marked, newest first, each with Undo (it comes back into discovery at once). */
export function NotInterestedList({ items }: { items: (Omit<NotInterestedItem, "at"> & { at: string })[] }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = items.filter((i) => !gone.has(keyOf(i)));

  const undo = async (i: (typeof items)[number]) => {
    const k = keyOf(i);
    setBusy(k);
    setError(null);
    const r = await unmarkNotInterestedAction({ tmdbId: i.tmdbId, mediaType: i.mediaType }).catch(() => null);
    setBusy(null);
    if (r?.ok) setGone((g) => new Set(g).add(k));
    else setError(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
  };

  if (shown.length === 0) return <p className="border-y border-line py-6 text-[15px] text-fg-3">{items.length === 0 ? "Nothing here. Titles you mark Not interested show up in this list." : "All of these are back in your lists and discovery."}</p>;
  return (
    <>
      <ul className="divide-y divide-line border-y border-line">
        {shown.map((i) => (
          <li key={keyOf(i)} className="flex items-center gap-4 py-3.5">
            <Link href={i.href} aria-label={i.title} className="relative h-[90px] w-[60px] shrink-0 overflow-hidden rounded-lg bg-s2 ring-1 ring-white/10">
              {i.posterPath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${IMG}/w185${i.posterPath}`} alt="" loading="lazy" decoding="async" className="size-full object-cover opacity-80" />
              ) : (
                <span className="flex size-full items-center justify-center font-serif text-3xl text-fg/25">{i.title.replace(/^(the|a|an) /i, "")[0]}</span>
              )}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={i.href} className="block truncate text-[16px] font-semibold leading-tight hover:underline">
                {i.title}
              </Link>
              <p className="mt-1 truncate text-[13px] text-fg-3">
                {[i.mediaType === "tv" ? "TV show" : "Movie", i.year, `Marked ${dateText(i.at)}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <button type="button" disabled={busy === keyOf(i)} onClick={() => void undo(i)} className="btn btn-text shrink-0 disabled:opacity-60" aria-label={`Undo not interested: ${i.title}`}>
              {busy === keyOf(i) ? "Undoing…" : "Undo"}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-3 text-sm text-fg-2">
          {error}
        </p>
      )}
    </>
  );
}
