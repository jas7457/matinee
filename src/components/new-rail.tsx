"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtDate, fmtRuntime } from "@/lib/format";
import type { MovieItem } from "@/lib/movies-query";
import { ArrowLeft, ArrowRight, Calendar, Play } from "./icons";
import { ServiceLogos } from "./movie-card";
import { PosterScores } from "./scores";
import { TrailerButton } from "./trailer-modal";

const IMG = "https://image.tmdb.org/t/p";

function RailCard({ movie, selected, trailerKey }: { movie: MovieItem; selected: string[]; trailerKey?: string }) {
  const meta = [fmtRuntime(movie.runtime), movie.genres.slice(0, 3).join(", ")].filter(Boolean).join(" · ");
  return (
    <article
      className="poster-card group/rc @container/card relative flex w-[min(310px,82vw)] shrink-0 snap-start flex-col overflow-hidden rounded-[18px] border bg-s1 transition-[transform,border-color,box-shadow] duration-300 ease-out-soft hover:-translate-y-1 min-[701px]:w-[380px] min-[1181px]:w-[420px] min-[701px]:rounded-[20px]"
      style={{
        "--tone": movie.posterColor ?? undefined,
        borderColor: "color-mix(in srgb, var(--tone) 24%, var(--line-2))",
        boxShadow: "0 12px 28px -16px color-mix(in srgb, var(--tone) 55%, transparent), 0 6px 14px -8px rgb(0 0 0 / 0.7)",
      } as React.CSSProperties}
    >
      <div className="relative aspect-video overflow-hidden bg-s2">
        {movie.backdropPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w780${movie.backdropPath}`} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-700 ease-out-soft group-hover/rc:scale-[1.04]" />
        ) : (
          <div className="size-full" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--tone) 40%, #000), var(--s1))" }} />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-transparent to-40%" />
        {trailerKey && (
          // Above the card's stretched link. Shown on hover / keyboard focus; always visible on touch screens.
          <TrailerButton
            videoKey={trailerKey}
            title={movie.title}
            className="absolute left-1/2 top-1/2 z-10 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/55 text-white opacity-0 backdrop-blur-sm transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-accent hover:text-on-accent focus-visible:opacity-100 group-hover/rc:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Play className="ml-0.5 size-[22px]" />
          </TrailerButton>
        )}
        <span
          title={`At home ${fmtDate(movie.homeReleaseDate)}`}
          className="pointer-events-none absolute left-3 top-3 inline-flex h-7 items-center gap-1.5 rounded-[9px] border border-line-2 bg-bg/85 pl-2 pr-2.5 text-[13px] font-semibold"
        >
          <Calendar className="size-3.5 text-[var(--tone,#8f9bb3)]" />
          {movie.homeLabel}
        </span>
        <ServiceLogos movie={movie} selected={selected} className="absolute right-3 top-3 rounded-[11px] border border-line-2 bg-bg/85 p-1 [&_a>*]:size-6 [&>span]:size-6" />
      </div>
      <div className="flex flex-1 flex-col gap-1 px-4 pb-4 pt-3.5 min-[701px]:px-[18px]">
        <h3 className="truncate font-serif text-[26px] leading-[1.05] tracking-[-0.005em] min-[701px]:text-[30px]" title={movie.title}>
          <Link href={`/movie/${movie.tmdbId}`} className="outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
            {movie.title}
          </Link>
        </h3>
        {movie.overview && <p className="mt-0.5 line-clamp-2 text-[13.5px] leading-[1.4] text-fg-2">{movie.overview}</p>}
        {meta && <p className="mt-1 truncate text-[13px] text-fg-3">{meta}</p>}
        <div className="mt-auto pt-3">
          <div className="flex items-center gap-[22px] border-t border-line pt-3 max-[700px]:justify-between max-[700px]:gap-3.5">
            <PosterScores movie={movie} />
          </div>
        </div>
      </div>
    </article>
  );
}

/** "New this week": wide backdrop cards, scrollable, with arrows on desktop. */
export function NewRail({ items, since, selectedServices, trailers = {} }: { items: MovieItem[]; since: string | null; selectedServices: string[]; trailers?: Record<number, string> }) {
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
        <h2 id="new-this-week" className="whitespace-nowrap font-serif text-[30px] font-normal leading-none min-[701px]:text-[34px]">
          New this week
        </h2>
        <span className="hidden pb-[3px] text-sm text-fg-3 min-[701px]:inline">
          <b className="font-medium text-accent-2">{items.length}</b> landed at home{since ? ` since ${since}` : ""}
        </span>
        <div className="ml-auto hidden items-center gap-2 min-[701px]:flex">
          {([-1, 1] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => scrollBy(dir)}
              disabled={dir === -1 ? edge.start : edge.end}
              aria-label={dir === -1 ? "Scroll back" : "Scroll forward"}
              className="grid size-10 place-items-center rounded-xl border border-line-2 bg-s1 transition-colors hover:border-line-3 hover:bg-s2 disabled:pointer-events-none disabled:opacity-35"
            >
              {dir === -1 ? <ArrowLeft className="size-[18px]" /> : <ArrowRight className="size-[18px]" />}
            </button>
          ))}
        </div>
      </div>
      <div ref={scroller} onScroll={measure} className="rail-scroll no-scrollbar flex snap-x snap-mandatory overflow-x-auto pb-5 pt-1 min-[701px]:[--rail-gap:18px]">
        <div aria-hidden className="rail-gutter" />
        {items.map((m) => (
          <RailCard key={m.tmdbId} movie={m} selected={selectedServices} trailerKey={trailers[m.tmdbId]} />
        ))}
        <div aria-hidden className="rail-gutter" />
      </div>
    </section>
  );
}
