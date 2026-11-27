"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { markEpisodeAction } from "@/app/tv-actions";
import type { ContinueItem } from "@/lib/tv-ui-queries";
import { episodeCode } from "@/lib/tv-ui";
import { Check, ChevronLeft, ChevronRight } from "../icons";

const IMG = "https://image.tmdb.org/t/p";

type Card = ContinueItem & { checked: boolean };

/**
 * "Continue watching": the user's Watching shows with an episode waiting, as wide backdrop cards (the same family as "New this week"):
 * show, "S2 E5 · Title", a progress bar, and a quiet "Watched" pill that checks the episode off right there (the card then moves on to
 * the next episode, or goes away when the user is caught up). Shown on /tv and on Library's TV tab; only for signed-in users with something to show.
 */
export function ContinueWatching({ items, className = "", inline = false }: { items: ContinueItem[]; className?: string; /** Inside an existing page wrapper (Library): no full-bleed gutters. */ inline?: boolean }) {
  const [cards, setCards] = useState<Card[]>(() => items.map((i) => ({ ...i, checked: false })));
  const [base, setBase] = useState(items);
  if (base !== items) {
    setBase(items);
    setCards(items.map((i) => ({ ...i, checked: false })));
  }
  const [toast, setToast] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (el) setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, cards.length]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const watch = async (c: Card) => {
    if (c.checked) return;
    const at = (id: number, f: (x: Card) => Card | null) =>
      setCards((l) =>
        l.flatMap((x) => {
          if (x.showId !== id) return [x];
          const next = f(x);
          return next ? [next] : [];
        }),
      );
    at(c.showId, (x) => ({ ...x, checked: true }));
    const r = await markEpisodeAction({ showId: c.showId, season: c.season, episode: c.episode, watched: true }).catch(() => null);
    if (!r || !r.ok) {
      at(c.showId, (x) => ({ ...x, checked: false }));
      setToast(r && !r.ok ? r.error : "Couldn’t save. Please try again.");
      return;
    }
    const p = r.progress;
    if (!p.upNext || r.shelf !== "watching") {
      at(c.showId, () => null);
      if (!p.upNext) setToast(p.ended && p.complete ? `You finished ${c.name}.` : `You’re caught up on ${c.name}.`);
      return;
    }
    at(c.showId, (x) => ({ ...x, checked: false, season: p.upNext!.season, episode: p.upNext!.episode, episodeName: p.upNext!.name, behind: p.behind, watched: p.watched, aired: p.aired, pct: p.pct }));
  };

  if (!cards.length && !toast) return null;
  const step = () => {
    const card = scroller.current?.querySelector("article");
    return card ? (card.getBoundingClientRect().width + 18) * 2 : 600;
  };
  return (
    <section aria-labelledby="continue-watching" className={className}>
      <div className={`${inline ? "" : "wrap "}mb-4 flex items-end gap-3.5`}>
        <h2 id="continue-watching" className="whitespace-nowrap text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
          Continue watching
        </h2>
        <div className="ml-auto hidden items-center gap-2 min-[701px]:flex">
          {([-1, 1] as const).map((dir) => (
            <button key={dir} type="button" onClick={() => scroller.current?.scrollBy({ left: dir * step(), behavior: "smooth" })} disabled={dir === -1 ? edge.start : edge.end} aria-label={dir === -1 ? "Scroll back" : "Scroll forward"} className="btn btn-text btn-circle disabled:invisible">
              {dir === -1 ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
            </button>
          ))}
        </div>
      </div>
      <div ref={scroller} onScroll={measure} className={`no-scrollbar flex snap-x snap-mandatory overflow-x-auto pb-2 pt-1 ${inline ? "gap-3 min-[701px]:gap-[18px]" : "rail-scroll min-[701px]:[--rail-gap:18px]"}`}>
        {!inline && <div aria-hidden className="rail-gutter" />}
        {cards.map((c) => (
          <article key={c.showId} className="group/rc relative w-[min(300px,80vw)] shrink-0 snap-start min-[701px]:w-[340px]">
            <div className="grid aspect-video grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl bg-s2">
              {c.backdropPath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${IMG}/w780${c.backdropPath}`} alt="" loading="lazy" decoding="async" className="col-start-1 row-start-1 size-full object-cover" />
              ) : (
                <div className="col-start-1 row-start-1 bg-gradient-to-br from-s3 to-s1" />
              )}
              <div className="pointer-events-none relative z-[1] col-start-1 row-start-1 bg-gradient-to-t from-black/90 via-black/30 via-50% to-transparent to-80%" />
              <div className="relative z-[1] col-start-1 row-start-1 flex min-w-0 flex-col justify-end px-4 pb-4">
                <h3 className="truncate text-[18px] font-semibold leading-[1.15] tracking-[-0.01em] text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.45)] min-[701px]:text-[20px]" title={c.name}>
                  <Link href={`/tv/${c.showId}?season=${c.season}#seasons`} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
                    {c.name}
                  </Link>
                </h3>
                <p className="mt-1 truncate text-[13px] text-white/80 [text-shadow:0_1px_2px_rgb(0_0_0/0.5)]">
                  <span className="num font-semibold text-white">{episodeCode(c.season, c.episode)}</span>
                  {c.episodeName ? ` · ${c.episodeName}` : ""}
                  {c.behind > 1 ? ` · ${c.behind} to watch` : ""}
                </p>
                <span role="img" aria-label={`${c.pct}% watched`} className="mt-2.5 block h-[3px] overflow-hidden rounded-full bg-white/25">
                  <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${c.pct}%` }} />
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-pressed={c.checked}
              aria-label={`Mark ${c.name} ${episodeCode(c.season, c.episode)} watched`}
              onClick={() => void watch(c)}
              className={`hit press absolute right-3 top-3 z-10 inline-flex h-8 max-[700px]:h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-white backdrop-blur-[14px] backdrop-saturate-[1.4] transition-colors ${c.checked ? "bg-white/30" : "bg-[rgb(10_12_24/0.5)] hover:bg-white/25"}`}
            >
              <Check className="size-3.5" />
              Watched
            </button>
          </article>
        ))}
        {!inline && <div aria-hidden className="rail-gutter" />}
      </div>
      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-[80] mx-auto w-fit max-w-[calc(100%-32px)] rounded-full border border-line-3 bg-pop px-5 py-3 text-sm text-fg shadow-[0_20px_50px_-12px_rgb(0_0_0/0.8)] max-[700px]:bottom-[calc(70px+env(safe-area-inset-bottom))]">
          {toast}
        </div>
      )}
    </section>
  );
}
