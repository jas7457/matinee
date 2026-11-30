import { fmtDate } from "@/lib/format";
import type { ShowItem } from "@/lib/shows-query";
import { PosterCard, ServiceLogos } from "./movie-card";
import { PosterScores, scoresHidden } from "./scores";

/** One TV show: the same poster card as movies (chip with the latest season's premiere, scores, service logos). Coming soon: the announced season. */
export function ShowCard({
  show,
  sort,
  selectedServices = [],
  priority = false,
  chip,
  note,
  progress,
  glow = false,
  hideNotInterested = false,
}: {
  show: ShowItem;
  sort?: string;
  selectedServices?: string[];
  priority?: boolean;
  /** Replaces the poster's chip (library, lists: "TV"). */
  chip?: { label: string; highlight?: boolean };
  /** Replaces the line under the title (library: "Added Nov 20"). */
  note?: string;
  /** Library: how far through the show the viewer is (percentage of aired episodes watched), as a thin bar under the title. */
  progress?: number;
  /** Mark the card with its poster colours for the page background (PosterGlow). */
  glow?: boolean;
  /** Discovery grids only: see `PosterCard`. */
  hideNotInterested?: boolean;
}) {
  const soon = show.soon;
  const sub = note ?? (soon ? [soon.kind === "series" ? "New series" : "New season", show.genres[0]].filter(Boolean).join(" · ") : show.sub);
  return (
    <PosterCard
      id={show.tmdbId}
      media="tv"
      title={show.name}
      posterPath={show.posterPath}
      posterColor={show.posterColor}
      glowColors={glow ? { dominant: show.posterColor, accent: show.posterAccent ?? null } : undefined}
      trailerKey={show.trailerKey}
      priority={priority}
      highlight={chip?.highlight}
      chipLabel={chip?.label ?? soon?.chip ?? show.chip}
      chipTitle={soon ? `Season ${soon.seasonNumber} ${soon.out ? "out" : "premieres"} ${fmtDate(soon.date)}` : show.years ? `${show.years}${show.status ? ` · ${show.status}` : ""}` : (show.status ?? "")}
      scores={scoresHidden(show) ? null : <PosterScores movie={show} sortKey={sort} />}
      sub={sub}
      year={(show.firstAirDate ?? show.years)?.slice(0, 4)}
      hideNotInterested={hideNotInterested}
    >
      {progress !== undefined && (
        <span role="img" aria-label={`${progress}% watched`} className="mt-1.5 block h-[3px] overflow-hidden rounded-full bg-white/[0.12]">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
        </span>
      )}
      <ServiceLogos movie={show} selected={selectedServices} className="relative mt-2" />
    </PosterCard>
  );
}
