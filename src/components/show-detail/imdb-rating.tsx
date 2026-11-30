import { episodeImdbUrl, fmtImdb } from "@/lib/episode-ratings";
import { ImdbIcon } from "../score-icons";

/**
 * An episode's IMDb rating: the IMDb mark + "8.4" (from OMDb, filled by the daily sync). A link to the episode's IMDb page when its id is
 * known (validated in lib/outbound-links.ts), plain text otherwise. Renders nothing when there is no rating.
 */
export function EpisodeImdb({ rating, imdbId, label }: { rating: number | null | undefined; imdbId?: string | null; label: string }) {
  if (typeof rating !== "number" || !(rating > 0)) return null;
  const href = episodeImdbUrl(imdbId);
  const body = (
    <>
      <ImdbIcon className="h-[11px] w-[22px] shrink-0" />
      <span className="num font-semibold text-fg-2">{fmtImdb(rating)}</span>
    </>
  );
  const cls = "inline-flex items-center gap-1 whitespace-nowrap align-middle";
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}: IMDb rating ${fmtImdb(rating)} (opens in a new tab)`} className={`${cls} -my-1.5 rounded-sm py-1.5 outline-offset-2 transition-colors hover:[&_span]:text-fg`}>
      {body}
    </a>
  ) : (
    <span role="img" aria-label={`${label}: IMDb rating ${fmtImdb(rating)}`} className={cls}>
      {body}
    </span>
  );
}

/** The season's IMDb average, "[IMDb] avg 8.6" (nothing when it is unknown). It sits inside the season row's button, which already names the season. */
export function SeasonImdbAvg({ avg }: { avg: number | null | undefined }) {
  if (typeof avg !== "number" || !(avg > 0)) return null;
  return (
    <span role="img" aria-label={`IMDb average ${fmtImdb(avg)}`} className="inline-flex items-center gap-1 whitespace-nowrap align-middle">
      <ImdbIcon className="h-[11px] w-[22px] shrink-0" />
      <span>
        avg <span className="font-semibold text-fg-2">{fmtImdb(avg)}</span>
      </span>
    </span>
  );
}
