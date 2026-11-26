"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtDate, fmtRuntime } from "@/lib/format";
import { titleKey } from "@/lib/title-key";
import type { MovieItem } from "@/lib/movies-query";
import type { ShowItem } from "@/lib/shows-query";
import type { FilterScope } from "./filters-provider";
import { ChevronLeft, ChevronRight } from "./icons";
import { ServiceLogos } from "./movie-card";
import { CardShelfButton } from "./shelf-menu";
import { PosterScores } from "./scores";
import { TrailerPlay } from "./trailer-play";

const IMG = "https://image.tmdb.org/t/p";

/**
 * A "New this week" card: the backdrop with the title, meta and up to 3 service logos on a scrim, the scores as plain text
 * under it. No card box, border or glow. The backdrop block is a grid (not positioned) on purpose: the title's stretched link
 * and the ▶ then share the article's stacking context, so the whole card opens the movie and only the ▶ opens the trailer.
 */
function RailCard({ item, selected, scope }: { item: MovieItem | ShowItem; selected: string[]; scope: FilterScope }) {
  const tv = scope === "tv";
  const theaters = scope === "theaters";
  // A show in the shape this card draws (name → title, "TV" side: the link, the chip, the meta line).
  const movie = tv ? (item as ShowItem) : (item as MovieItem);
  const title = tv ? (item as ShowItem).name : (item as MovieItem).title;
  const href = `/${tv ? "tv" : "movie"}/${movie.tmdbId}`;
  const meta = tv
    ? [(item as ShowItem).sub.split(" · ")[0], (item as ShowItem).genres.slice(0, 2).join(", ")].filter(Boolean).join(" · ")
    : [fmtRuntime((item as MovieItem).runtime), movie.genres.slice(0, 2).join(", ")].filter(Boolean).join(" · ");
  const chipLabel = tv ? (item as ShowItem).chip : theaters ? (item as MovieItem).theatersLabel : (item as MovieItem).homeLabel;
  const chipTitle = tv ? ((item as ShowItem).years ?? "") : theaters ? `Opened ${fmtDate((item as MovieItem).usTheatricalDate)}` : `At home ${fmtDate((item as MovieItem).homeReleaseDate)}`;
  return (
    <article
      data-preview={titleKey(tv ? "tv" : "movie", movie.tmdbId)}
      data-media={tv ? "tv" : undefined}
      className="poster-card group/rc @container/card relative w-[min(310px,82vw)] shrink-0 snap-start transition-transform duration-300 ease-out-soft hover:-translate-y-0.5 min-[701px]:w-[380px] min-[1181px]:w-[420px]"
      style={{ "--tone": movie.posterColor ?? undefined } as React.CSSProperties}
    >
      <div className="grid aspect-video grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl bg-s2">
        {movie.backdropPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w780${movie.backdropPath}`} alt="" loading="lazy" decoding="async" className="col-start-1 row-start-1 size-full object-cover transition-transform duration-700 ease-out-soft group-hover/rc:scale-[1.04]" />
        ) : (
          <div className="col-start-1 row-start-1" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--tone) 40%, #000), var(--s1))" }} />
        )}
        <div className="pointer-events-none col-start-1 row-start-1 bg-gradient-to-t from-black/85 via-black/25 via-45% to-transparent to-75%" />
        <div className="col-start-1 row-start-1 flex min-w-0 flex-col justify-end px-4 pb-3.5">
          <h3 className="truncate text-[20px] font-semibold leading-[1.15] tracking-[-0.01em] text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.45)] min-[701px]:text-[22px]" title={title}>
            <Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
              {title}
            </Link>
          </h3>
          <div className="mt-1 flex items-center justify-between gap-3">
            {meta && <p className="min-w-0 truncate text-[13px] text-white/75 [text-shadow:0_1px_2px_rgb(0_0_0/0.5)]">{meta}</p>}
            {theaters ? (
              (movie as MovieItem).atHome && <span className="ml-auto shrink-0 text-xs font-medium text-white/80 [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">Also at home</span>
            ) : (
              <ServiceLogos movie={movie} selected={selected} compact className="relative ml-auto shrink-0" />
            )}
          </div>
        </div>
      </div>
      {/* Centered on the backdrop (16:9, so half its height is 28.125% of the card's width). */}
      <TrailerPlay videoKey={movie.trailerKey} title={title} group="rc" size="lg" className="top-[28.125cqw]" />
      <CardShelfButton tmdbId={movie.tmdbId} title={title} media={tv ? "tv" : "movie"} group="rc" className="right-3 top-3" />
      <span
        title={chipTitle}
        className="pointer-events-none absolute left-3 top-3 inline-flex h-7 items-center rounded-lg bg-[rgb(10_12_24/0.45)] px-2.5 text-[13px] font-semibold text-white backdrop-blur-[14px] backdrop-saturate-[1.4]"
      >
        {chipLabel}
      </span>
      <div className="flex items-center gap-[22px] px-1 pt-3 max-[700px]:gap-3.5 max-[700px]:has-[>:nth-child(3)]:justify-between">
        <PosterScores movie={movie} />
      </div>
    </article>
  );
}

/** "New this week" (At Home) / "Opening this week" (In Theaters): wide backdrop cards, scrollable, with arrows on desktop. */
export function NewRail({ items, since, selectedServices, scope = "home" }: { items: (MovieItem | ShowItem)[]; since: string | null; selectedServices: string[]; scope?: FilterScope }) {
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
  }, [measure, items.length]);

  const step = () => {
    const card = scroller.current?.querySelector("article");
    return card ? (card.getBoundingClientRect().width + 18) * 2 : 600;
  };
  const scrollBy = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * step(), behavior: "smooth" });

  return (
    <section aria-labelledby="new-this-week">
      <div className="wrap mb-4 mt-8 flex items-end gap-3.5 min-[701px]:mt-[34px]">
        <h2 id="new-this-week" className="whitespace-nowrap text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] min-[701px]:text-[22px]">
          {scope === "theaters" ? "Opening this week" : "New this week"}
        </h2>
        <span className="hidden pb-[3px] text-sm text-fg-3 min-[701px]:inline">
          <b className="num font-medium text-fg-3">{items.length}</b> {scope === "tv" ? "premiered" : scope === "theaters" ? "opened" : "landed at home"}{since ? ` since ${since}` : ""}
        </span>
        <div className="ml-auto hidden items-center gap-2 min-[701px]:flex">
          {([-1, 1] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => scrollBy(dir)}
              disabled={dir === -1 ? edge.start : edge.end}
              aria-label={dir === -1 ? "Scroll back" : "Scroll forward"}
              className="btn btn-text btn-circle disabled:invisible"
            >
              {dir === -1 ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
            </button>
          ))}
        </div>
      </div>
      <div ref={scroller} onScroll={measure} className="rail-scroll no-scrollbar flex snap-x snap-mandatory overflow-x-auto pb-5 pt-1 min-[701px]:[--rail-gap:18px]">
        <div aria-hidden className="rail-gutter" />
        {items.map((m) => (
          <RailCard key={m.tmdbId} item={m} selected={selectedServices} scope={scope} />
        ))}
        <div aria-hidden className="rail-gutter" />
      </div>
    </section>
  );
}
