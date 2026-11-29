"use client";

import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";
import { EyeOff } from "./icons";
import { useTitles } from "./titles-provider";

/**
 * Movie / show page, under the meta line: "Not interested · Undo" once the viewer marked the title (nothing otherwise, and nothing signed
 * out). The mark itself is in the shelf menu; Undo here is the same switch.
 */
export function NotInterestedLine({ tmdbId, media = "movie" }: { tmdbId: number; media?: MediaType }) {
  const t = useTitles();
  const key = titleKey(media, tmdbId);
  if (!t?.signedIn || !t.isNotInterested(key)) return null;
  return (
    <p data-not-interested className="mt-2 flex items-center gap-2 text-[15px] font-medium text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
      <EyeOff className="size-4 shrink-0 text-fg-3" />
      <span>Not interested</span>
      <button type="button" onClick={() => t.setNotInterested(key, false)} className="hit press -my-1 rounded-full px-2 py-1 text-fg-3 underline-offset-2 transition-colors hover:text-fg hover:underline">
        Undo
      </button>
    </p>
  );
}

/** Search results: a quiet "Not interested" under a card's title for a title the viewer marked (search keeps them, discovery doesn't). */
export function NotInterestedMark({ tmdbId, media = "movie" }: { tmdbId: number; media?: MediaType }) {
  const t = useTitles();
  if (!t?.isNotInterested(titleKey(media, tmdbId))) return null;
  return (
    <p data-not-interested className="mt-1 flex items-center gap-1 truncate text-xs text-fg-3">
      <EyeOff className="size-3" />
      Not interested
    </p>
  );
}

/**
 * A discovery grid's cell that leaves with its title: renders nothing once the viewer marked it "Not interested" (Undo, or a refused write,
 * brings it back). For the server-rendered rails ("More like this"); the client lists do the same on their own (`dropMarked`).
 */
export function HideWhenNotInterested({ tmdbId, media = "movie", children }: { tmdbId: number; media?: MediaType; children: React.ReactNode }) {
  const t = useTitles();
  return t?.isNotInterested(titleKey(media, tmdbId)) ? null : children;
}
