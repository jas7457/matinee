import Link from "next/link";
import type { SearchTv } from "@/lib/search";
import { CardActions } from "../card-actions";
import { NotInterestedMark } from "../not-interested";
import { Poster } from "../poster";

/** A TV show in the search results: TMDB's poster, "TV" chip, name and first-air year (opens `/tv/<id>`). Scores and services come with the show page. */
export function TvCard({ show, priority = false }: { show: SearchTv; priority?: boolean }) {
  return (
    <article data-card className="poster-card rise group/card relative min-w-0">
      <div className="poster-frame relative aspect-[2/3] overflow-hidden rounded-xl bg-s2">
        <div className="size-full transition-transform duration-500 ease-out-soft group-hover/card:scale-[1.035]">
          <Poster title={show.name} posterPath={show.posterPath} priority={priority} />
        </div>
        <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />
        <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center rounded-lg border border-line-2 bg-bg/85 px-2 py-[5px] text-xs font-semibold leading-none text-fg">TV</span>
      </div>
      <CardActions tmdbId={show.id} media="tv" title={show.name} year={show.year} posterPath={show.posterPath} keepNotInterested />
      <div className="px-0.5 pt-2.5">
        <h3 className="truncate text-sm font-semibold leading-tight tracking-[-0.005em]" title={show.name}>
          <Link href={`/tv/${show.id}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
            {show.name}
          </Link>
        </h3>
        {show.year && <p className="mt-1 truncate text-xs text-fg-3">{show.year}</p>}
        <NotInterestedMark tmdbId={show.id} media="tv" />
      </div>
    </article>
  );
}
