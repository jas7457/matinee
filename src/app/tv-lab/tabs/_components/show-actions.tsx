"use client";

import { useState } from "react";
import { StarInput } from "@/components/star-rating";
import { TrailerButton } from "@/components/trailer-modal";
import { Bookmark, ChevronDown, ChevronRight, ListPlus, Play } from "./icons";

const base = "inline-flex h-11 items-center gap-2 border text-[15px] font-semibold leading-none text-fg transition-colors";

/** The hero's buttons, as on the movie page: one filled Watch trailer, then Want to watch / Add to list / IMDb as quiet ones. Shelf and list are visual only here. */
export function ShowActions({ trailerKey, title, imdbId }: { trailerKey: string | null; title: string; imdbId: string | null }) {
  const [want, setWant] = useState(false);
  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
      {trailerKey && (
        <TrailerButton videoKey={trailerKey} title={title} className="btn btn-primary">
          <Play className="size-3.5" />
          Watch trailer
        </TrailerButton>
      )}
      <span className="inline-flex">
        {want ? (
          <button type="button" onClick={() => setWant(false)} className={`${base} rounded-full border-line-3 bg-white/[0.14] pl-4 pr-3.5 hover:bg-white/[0.2]`}>
            <Bookmark className="size-4" />
            Want to watch
            <ChevronDown className="size-3.5 opacity-70" />
          </button>
        ) : (
          <>
            <button type="button" onClick={() => setWant(true)} className={`${base} rounded-l-full border-r-0 border-line-3 bg-white/[0.08] pl-4 pr-3.5 hover:bg-white/[0.14]`}>
              <Bookmark className="size-4" />
              Want to watch
            </button>
            <button type="button" aria-label="Choose a shelf" className={`${base} rounded-r-full border-line-3 bg-white/[0.08] px-2.5 hover:bg-white/[0.14]`}>
              <ChevronDown className="size-3.5 opacity-70" />
            </button>
          </>
        )}
      </span>
      <button type="button" className="inline-flex h-11 items-center gap-2 rounded-full border border-line-3 bg-white/[0.08] px-4 text-[15px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.14]">
        <ListPlus className="size-4" />
        Add to list
      </button>
      {imdbId && (
        <a href={`https://www.imdb.com/title/${imdbId}/`} target="_blank" rel="noopener noreferrer" className="btn btn-text">
          IMDb
          <ChevronRight className="-ml-1 size-4" />
        </a>
      )}
    </div>
  );
}

/** "Your rating" as on the movie page (signed-out look, local state only). */
export function ShowRating() {
  const [q, setQ] = useState<number | null>(null);
  return (
    <section aria-label="Your rating" className="max-w-[640px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-[15px] font-semibold text-[var(--heading)]">Your rating</h2>
        <StarInput value={q} onChange={setQ} size={28} />
      </div>
      <p className="mt-1.5 text-[13px] text-fg-3">Rating a show adds it to Watched.</p>
      <button type="button" className="btn btn-text -ml-1 mt-4 h-9 text-[15px]">
        Write a review
      </button>
    </section>
  );
}
