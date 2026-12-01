import Link from "next/link";
import { homeSoonText } from "@/lib/coming-soon";
import { cardUsesFallback, fallbackSuffix } from "@/lib/date-fallback";
import { fmtDate, fmtRuntime, fmtShort } from "@/lib/format";
import type { Scope } from "@/lib/movie-filters";
import type { MovieItem } from "@/lib/movies-query";
import { Poster } from "./poster";
import { CardActions } from "./card-actions";
import { CardListButton } from "./lists/add-to-list";
import { NotInterestedMark } from "./not-interested";
import { CardShelfButton } from "./shelf-menu";
import { PosterScores, scoresHidden } from "./scores";
import { ServiceLogo } from "./service-logo";
import { TrailerPlay } from "./trailer-play";
import { titleKey } from "@/lib/title-key";
import type { MediaType } from "@/lib/validation";

/** Services that look identical on a poster (same brand logo): show only the first one. */
const SAME_BRAND: Record<string, string> = {
  "amazon-video": "prime-video",
  "apple-tv-store": "apple-tv",
};

/** Every service it's on (stream/free/rent/buy merged, same-brand logos merged), in display order. */
export function uniqueServices(movie: Pick<MovieItem, "where">) {
  const seen = new Set<string>();
  return movie.where
    .flatMap((g) => g.services)
    .filter((s) => {
      const brand = SAME_BRAND[s.key] ?? s.key;
      if (seen.has(brand)) return false;
      seen.add(brand);
      return true;
    });
}

/**
 * Poster grid: 2 columns on a phone; from 640px as many columns as fit with cards at least 184px wide (auto-fill), so a card never grows
 * past ~250px (the old fixed 3/4/5 columns let cards reach ~310px on tablets and ~290px around 1280px). At the 1376px content width: 6.
 */
export const GRID = "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(184px,1fr))] sm:gap-x-4 sm:gap-y-[30px]";

const MAX_LOGOS = 5;
const COMPACT_LOGOS = 3;

/** Logos of the services a movie is on; each opens that service (above the card's stretched link). */
export function ServiceLogos({ movie, selected = [], className = "", compact = false }: { movie: Pick<MovieItem, "where">; selected?: string[]; className?: string; compact?: boolean }) {
  const svcs = uniqueServices(movie);
  // Services you picked come first.
  const ordered = [...svcs.filter((s) => selected.includes(s.key)), ...svcs.filter((s) => !selected.includes(s.key))];
  // compact (rail cards): at most 3 logos, then a plain "+N".
  const extra = compact ? ordered.length - COMPACT_LOGOS : ordered.length - MAX_LOGOS;
  const shown = compact ? ordered.slice(0, COMPACT_LOGOS) : ordered.slice(0, extra > 0 ? MAX_LOGOS - 1 : MAX_LOGOS);
  if (!ordered.length) return null;
  return (
    <div className={`z-10 flex items-center gap-1 ${className}`}>
      {shown.map((s) => (
        <a
          key={s.key}
          href={s.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Watch on ${s.name}`}
          title={`Watch on ${s.name}`}
          className={`rounded-md outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-accent-hi ${selected.includes(s.key) ? "ring-[1.5px] ring-fg" : ""}`}
        >
          <ServiceLogo name={s.name} logoPath={s.logoPath} className={compact ? "size-5 rounded-[6px]" : undefined} />
        </a>
      ))}
      {extra > 0 && compact && (
        <span title={ordered.slice(COMPACT_LOGOS).map((s) => s.name).join(", ")} className="ml-0.5 text-xs font-medium text-white/80 [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
          +{extra}
        </span>
      )}
      {extra > 0 && !compact && (
        <span title={ordered.slice(MAX_LOGOS - 1).map((s) => s.name).join(", ")} className="grid size-[21px] place-items-center rounded-md bg-s3 text-[10px] font-semibold text-fg-2">
          +{extra + 1}
        </span>
      )}
    </div>
  );
}

/**
 * The poster card chrome shared by movies and TV shows: poster with the date chip (top left) and the scores (bottom), the trailer ▶,
 * the shelf / list buttons, then title, a sub line and whatever `children` adds (service logos). `media` picks where it links.
 */
export function PosterCard({
  id,
  media = "movie",
  title,
  posterPath,
  posterColor,
  glowColors,
  trailerKey,
  priority = false,
  chipLabel,
  chipTitle,
  chipFallback = false,
  highlight = false,
  scores,
  sub,
  year,
  hideNotInterested = false,
  children,
}: {
  id: number;
  media?: MediaType;
  title: string;
  posterPath: string | null;
  posterColor: string | null;
  /** The poster's colours, as data attributes the page background (PosterGlow) reads. Unset = nothing is rendered. */
  glowColors?: { dominant: string | null; accent: string | null };
  trailerKey: string | null;
  priority?: boolean;
  chipLabel: string;
  chipTitle: string;
  /** The chip's date is the reference country's (none announced here): an asterisk, and `(US date)` for screen readers. The page footnote explains it. */
  chipFallback?: boolean;
  /** Fill the chip with the accent (watchlist: "Now streaming"). */
  highlight?: boolean;
  /** The score strip's content, or null for none. */
  scores: React.ReactNode;
  sub?: React.ReactNode;
  /** The release year, for the quick-actions sheet's header. */
  year?: string | null;
  /** In a discovery grid that drops a title when it is marked "Not interested" (the grid does the dropping; this hands focus on to the next card). Default: the card stays, with its marker. */
  hideNotInterested?: boolean;
  children?: React.ReactNode;
}) {
  return (
    // data-preview is the title key (minus the id for a show), so the hover host knows which preview route to ask.
    <article data-card data-preview={titleKey(media, id)} data-media={media === "tv" ? "tv" : undefined} {...(glowColors ? { "data-glow": id, "data-glow-c": glowColors.dominant ?? undefined, "data-glow-a": glowColors.accent ?? undefined } : null)} className="poster-card rise group/card @container/card relative min-w-0" style={{ "--tone": posterColor ?? undefined } as React.CSSProperties}>
      <div className="poster-frame relative aspect-[2/3] overflow-hidden rounded-xl bg-s2">
        <div className="size-full transition-transform duration-500 ease-out-soft group-hover/card:scale-[1.035]">
          <Poster title={title} posterPath={posterPath} priority={priority} />
        </div>
        <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]" />

        {/* date chip */}
        <span
          title={chipTitle}
          className={`pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-lg border py-[5px] pl-2 pr-2.5 text-xs font-semibold leading-none [@media(hover:hover)_and_(pointer:fine)]:@max-[199px]/card:group-hover/card:max-w-[calc(100%-104px)] [@media(hover:hover)_and_(pointer:fine)]:@max-[199px]/card:group-focus-within/card:max-w-[calc(100%-104px)] ${highlight ? "border-transparent bg-accent text-on-accent" : "border-line-2 bg-bg/85 text-fg"}`}
        >
          <i aria-hidden className={`size-1.5 rounded-full ${highlight ? "bg-on-accent" : "bg-[var(--tone,#8f9bb3)]"}`} />
          <span className="min-w-0 truncate" {...(chipFallback ? { "data-date-fallback": "" } : null)}>
            {chipLabel}
            {chipFallback && (
              <>
                <span aria-hidden>*</span>
                <span className="sr-only">{fallbackSuffix()}</span>
              </>
            )}
          </span>
        </span>

        {/* scores: three spread across the strip; one or two sit side by side from the left */}
        {scores && (
          <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-start gap-x-3.5 rounded-[10px] has-[>:nth-child(3)]:justify-between has-[>:nth-child(3)]:gap-x-1 border border-line-2 bg-bg/90 px-2 py-[7px] @[190px]/card:px-2.5">
            {scores}
          </div>
        )}
      </div>

      {/*
        Not inside the poster frame: the frame's hover transform makes it a stacking context, which would put the ▶ under
        the card's stretched link. Here it shares a context with the link and the logos (z-10), centered on the poster
        (a poster is 2:3, so its center is 75% of the card's width down; cqw = the card's width).
      */}
      <TrailerPlay videoKey={trailerKey} title={title} group="card" className="top-[75cqw] -translate-y-1/2" />

      <CardShelfButton tmdbId={id} title={title} media={media} />
      <CardListButton tmdbId={id} title={title} media={media} />
      <CardActions tmdbId={id} media={media} title={title} year={year} posterPath={posterPath} hideNotInterested={hideNotInterested} />

      <div className="px-0.5 pt-2.5">
        <h3 className="truncate text-sm font-semibold leading-tight tracking-[-0.005em] transition-colors duration-200 group-hover/card:text-[color-mix(in_srgb,var(--tone)_45%,white)]" title={title}>
          {/* Stretched link: the whole card opens the page; scores and service logos sit above it. */}
          <Link href={`/${media === "tv" ? "tv" : "movie"}/${id}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent-hi">
            {title}
          </Link>
        </h3>
        {sub && <p className="mt-1 truncate text-xs text-fg-3">{sub}</p>}
        <NotInterestedMark tmdbId={id} media={media} />
        {children}
      </div>
    </article>
  );
}

/** One movie: poster with the home date (top left) and the scores (bottom), title, meta and where to watch. */
export function MovieCard({
  movie,
  sort,
  selectedServices = [],
  priority = false,
  chip,
  note,
  scope = "home",
  hideScores = false,
  glow = false,
  hideNotInterested = false,
}: {
  movie: MovieItem;
  sort?: string;
  selectedServices?: string[];
  priority?: boolean;
  /** Replaces the poster's date chip (watchlist: "Now streaming"). `highlight` fills it with the accent. */
  chip?: { label: string; highlight?: boolean };
  /** Replaces the line under the title (watchlist: "Added Nov 20"). */
  note?: string;
  /** "theaters": the chip shows the theatrical date and there are no service logos (just an "Also at home" marker). */
  scope?: Scope;
  /** No score strip (a movie we have no scores for: the person page's TMDB-only cards). */
  hideScores?: boolean;
  /** Mark the card with its poster colours so the page background (PosterGlow) can follow the posters on screen. */
  glow?: boolean;
  /** Discovery grids only: see `PosterCard`. */
  hideNotInterested?: boolean;
}) {
  const theaters = scope === "theaters";
  // Coming soon: the announced date is the chip, scores show as on Now, and at home the service is named when TMDB names one.
  const soon = movie.soon ?? null;
  const runtime = fmtRuntime(movie.runtime);
  const meta = [runtime, movie.genres[0]].filter(Boolean).join(" · ");
  // Out already (release-day gap): a past day says it is still arriving; "Out today" is the chip, so the line keeps the date.
  const soonHome = soon?.kind === "home" ? (soon.out && soon.outText !== "Out today" ? "Arriving on services" : homeSoonText(soon.date, soon.service?.name ?? null)) : null;
  const usesFallback = cardUsesFallback(movie, scope);
  const soonHomeNode: React.ReactNode = soonHome && soon?.fallback ? <span data-date-fallback="">{soonHome}<span aria-hidden>*</span><span className="sr-only">{fallbackSuffix()}</span></span> : soonHome;
  const sub: React.ReactNode = note ?? soonHomeNode ?? (!theaters && sort === "theatrical" ? (movie.usTheatricalDate ? `In theaters ${fmtShort(movie.usTheatricalDate)}` : movie.theatricalElsewhere ? meta : "Streaming only") : meta);
  return (
    <PosterCard
      id={movie.tmdbId}
      title={movie.title}
      posterPath={movie.posterPath}
      posterColor={movie.posterColor}
      glowColors={glow ? { dominant: movie.posterColor, accent: movie.posterAccent ?? null } : undefined}
      trailerKey={movie.trailerKey}
      priority={priority}
      highlight={chip?.highlight}
      chipLabel={chip?.label ?? soon?.chip ?? (theaters ? movie.theatersLabel : movie.homeLabel)}
      chipFallback={!chip && usesFallback}
      chipTitle={(soon ? (soon.outText ?? `${soon.kind === "theaters" ? "In theaters" : soon.service ? `On ${soon.service.name}` : "Digital"} ${fmtDate(soon.date)}`) + (usesFallback ? fallbackSuffix() : "") : theaters ? `Opened ${fmtDate(movie.usTheatricalDate)}` : `At home ${fmtDate(movie.homeReleaseDate)}${usesFallback ? fallbackSuffix() : ""} · In theaters ${fmtDate(movie.usTheatricalDate)}`)}
      scores={hideScores || scoresHidden(movie) ? null : <PosterScores movie={movie} sortKey={sort} />}
      sub={sub}
      year={(movie.usTheatricalDate ?? movie.homeReleaseDate)?.slice(0, 4)}
      hideNotInterested={hideNotInterested}
    >
      {soon ? (
        // The service is only a label (its page isn't up yet): no link.
        soon.service && (
          <div className="relative mt-2 flex items-center gap-1.5">
            <ServiceLogo name={soon.service.name} logoPath={soon.service.logoPath} />
          </div>
        )
      ) : theaters ? (
        movie.atHome && <p className="mt-2 text-xs font-medium text-accent">Also at home</p>
      ) : (
        <ServiceLogos movie={movie} selected={selectedServices} className="relative mt-2" />
      )}
    </PosterCard>
  );
}

export function CardSkeleton() {
  return (
    <div>
      <div className="skeleton aspect-[2/3] rounded-xl" />
      <div className="space-y-1.5 pt-2.5">
        <div className="skeleton h-4 w-3/4 rounded" />
        <div className="skeleton h-3 w-1/2 rounded" />
      </div>
    </div>
  );
}
