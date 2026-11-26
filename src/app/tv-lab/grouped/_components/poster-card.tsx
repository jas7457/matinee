import Link from "next/link";
import { GRID } from "@/components/movie-card";
import { PosterScores } from "@/components/scores";
import type { Score } from "../_data/shows";

export { GRID };
const IMG = "https://image.tmdb.org/t/p";

/**
 * A poster card for movies and shows: the site's MovieCard look (chip top left, score strip on the poster, title, one meta line),
 * minus service logos, hover preview and shelf buttons (this is a static mock). `href` omitted = not clickable.
 */
export function PosterCard({
  title,
  posterPath,
  chip,
  meta,
  scores,
  href,
  priority = false,
}: {
  title: string;
  posterPath: string;
  chip: string;
  meta?: string | null;
  scores: { tomatometer: Score; popcornmeter: Score; imdb: Score };
  href?: string;
  priority?: boolean;
}) {
  return (
    <article className="poster-card rise group/card @container/card relative min-w-0">
      <div className="poster-frame relative aspect-[2/3] overflow-hidden rounded-xl bg-s2">
        <div className="size-full transition-transform duration-500 ease-out-soft group-hover/card:scale-[1.035]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${IMG}/w342${posterPath}`} alt={`${title} poster`} loading={priority ? "eager" : "lazy"} decoding="async" className="size-full object-cover" />
        </div>
        <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
        <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-lg border border-line-2 bg-bg/85 py-[5px] pl-2 pr-2.5 text-xs font-semibold leading-none text-fg">
          <i aria-hidden className="size-1.5 rounded-full bg-[#8f9bb3]" />
          {chip}
        </span>
        <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-start gap-x-3.5 rounded-[10px] border border-line-2 bg-bg/90 px-2 py-[7px] has-[>:nth-child(3)]:justify-between has-[>:nth-child(3)]:gap-x-1 @[190px]/card:px-2.5">
          <PosterScores movie={scores} />
        </div>
      </div>
      <div className="px-0.5 pt-2.5">
        <h3 className="truncate text-sm font-semibold leading-tight tracking-[-0.005em] transition-colors duration-200 group-hover/card:text-[color-mix(in_srgb,var(--tone,#8f9bb3)_45%,white)]" title={title}>
          {href ? (
            <Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
              {title}
            </Link>
          ) : (
            title
          )}
        </h3>
        {meta && <p className="mt-1 truncate text-xs text-fg-3">{meta}</p>}
      </div>
    </article>
  );
}
