import type { SeriesView } from "@/lib/series-view";
import { ChevronRight } from "../icons";
import { MovieCard } from "../movie-card";
import { SectionTitle } from "./movie-detail";

/** "Part 2 of the Becky series" under the title facts, linking to the series row further down. */
export function SeriesLine({ series }: { series: SeriesView }) {
  return (
    <p className="mt-2 text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
      <a href="#series" className="group/s inline-flex items-center gap-0.5 transition-colors hover:text-white">
        Part {series.partNo} of {series.phrase}
        <ChevronRight className="size-4 text-fg-3 transition-colors group-hover/s:text-white" />
      </a>
    </p>
  );
}

/** "The Becky series": every part in release order, like "More like this" (unreleased parts last, with their date). */
export function SeriesSection({ series }: { series: SeriesView }) {
  const note = series.seen === null ? `${series.parts.length} movies` : `You’ve seen ${series.seen} of ${series.parts.length}`;
  return (
    <section id="series" className="mt-12 scroll-mt-6" aria-labelledby="series-title">
      <div className="wrap">
        <SectionTitle note={note}>
          <span id="series-title">{series.title}</span>
        </SectionTitle>
      </div>
      <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
        <li aria-hidden className="rail-gutter" />
        {series.parts.map((p) => (
          <li key={p.id} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]" aria-current={p.current ? "true" : undefined}>
            <MovieCard movie={p.item} chip={{ label: p.chip, highlight: p.current }} note={`Part ${p.number}`} hideScores={!p.held} keepNotInterested />
          </li>
        ))}
        <li aria-hidden className="rail-gutter" />
      </ul>
    </section>
  );
}

