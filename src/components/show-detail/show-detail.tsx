import type { BackdropVariant } from "@/lib/backdrop-lab";
import { metaItems } from "@/lib/detail-layout";
import { fmtDate, langName, todayUS } from "@/lib/format";
import { airDates, episodesLabel, heroRunLine, showStatusLine, statusLabel } from "@/lib/show-status";
import type { ShowDetail, ShowItem } from "@/lib/shows-query";
import type { ShowExtras } from "@/lib/tmdb-show-extras";
import { ChevronRight, Play } from "../icons";
import { PageListButton } from "../lists/add-to-list";
import { MyRating, MyReview } from "../my-take";
import { uniqueServices } from "../movie-card";
import { PageShelfButton } from "../shelf-menu";
import { ShowCard } from "../show-card";
import { TrailerButton } from "../trailer-modal";
import { CREDIT, LinkSection, Ratings, Section, WhereToWatch } from "../movie-detail/cards";
import { CastSection, DetailLayout, FactGrid, PeopleLinks, SectionTitle, SimilarItem, SimilarRail, themeOf, type FactItem } from "../movie-detail/layout";
import { RatingsRefresh } from "../movie-detail/ratings-refresh";
import { ScoreRow } from "../movie-detail/score-row";
import type { WhereGroup } from "@/lib/movies-query";

/** Header accent / theme of a show page (the same per-poster palette the movie pages use). */
export const showThemeOf = (show: Pick<ShowDetail, "posterPalette" | "posterColor">) => themeOf(show);

/** Hero line 1: the service names that stream / rent it, from the offers we hold. */
function HeroStatus({ show }: { show: Pick<ShowDetail, "where" | "soon"> }) {
  const names = (groups: WhereGroup[]) => uniqueServices({ where: groups }).map((s) => s.name);
  const line = showStatusLine({
    streamNames: names(show.where.filter((g) => g.type === "stream" || g.type === "free")),
    rentNames: names(show.where.filter((g) => g.type === "rent" || g.type === "buy")),
    soon: show.soon,
  });
  return (
    <p data-status={line.kind} className="mt-2.5 flex items-center gap-2 text-[15px] font-medium text-fg [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
      <i aria-hidden className={`size-2 shrink-0 rounded-full ${line.kind === "none" ? "bg-fg-3" : "bg-accent"}`} />
      <span>{line.text}</span>
    </p>
  );
}

/** "Air dates": Premiered, the latest season, the next season / episode, the final episode. */
function AirDates({ show }: { show: ShowDetail }) {
  const today = todayUS();
  const cells = airDates(show);
  if (!cells.length) return null;
  return (
    <Section title="Air dates" first={false}>
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {cells.map((c) => (
          <div key={c.label} className="leading-snug">
            <small className="block text-xs text-fg-3">{c.label}</small>
            <b className="num text-[15px] font-medium">{fmtDate(c.date)}</b>
          </div>
        ))}
      </div>
      {show.nextEpisodeAirDate && show.nextEpisodeAirDate >= today && <p className="mt-2.5 text-[13px] text-fg-3">Dates are US air dates; streaming services can post episodes earlier.</p>}
    </Section>
  );
}

/** "Where to watch" empty state for a show (nothing on a US service). */
function whereEmpty(show: ShowDetail): string | undefined {
  if (show.soon && !show.soon.out) return `Not out yet. Season ${show.soon.seasonNumber} premieres ${fmtDate(show.soon.date)}.`;
  if (show.soon?.out) return `Out ${fmtDate(show.soon.date)}. We’ll list where to watch once it’s on a service.`;
  return undefined;
}

/**
 * The TV show page: the movie page's layout and parts (`DetailLayout`: hero artwork, tilted poster, per-poster theme, score block,
 * where to watch, overview, facts, cast, More like this) with TV's data: years running, seasons, status, network, creators, air dates.
 * No season or episode pages.
 */
export function ShowDetailView({
  show,
  extras,
  similar,
  mine = [],
  friends,
  lists,
  friendsAverage,
  defaultReviewVisibility,
  ratingsPending = false,
  backdropVariant = null,
  seasons,
  bell,
}: {
  show: ShowDetail;
  extras: ShowExtras | null;
  similar: ShowItem[];
  /** "My services" (my defaults) sort first in Where to watch. */
  mine?: string[];
  friends?: React.ReactNode;
  lists?: React.ReactNode;
  friendsAverage?: { stars: number; count: number } | null;
  defaultReviewVisibility?: "private" | "friends" | "public";
  ratingsPending?: boolean;
  /** Design lab only (`?backdrop=soft|medium|strong`): pinned backdrop. Null = off. */
  backdropVariant?: BackdropVariant | null;
  /** The Seasons section (episodes, check-offs; streamed in by the page). */
  seasons?: React.ReactNode;
  /** The notification bell next to the shelf buttons. */
  bell?: React.ReactNode;
}) {
  const trailerKey = show.trailerKey ?? extras?.trailerKey ?? null;
  // "TV-MA · 2021–present · 6 seasons · 60 episodes · Drama, Comedy"
  const metaBits = metaItems({
    year: show.years,
    runtime: [show.seasons ? `${show.seasons} ${show.seasons === 1 ? "season" : "seasons"}` : null, episodesLabel(show.episodes)].filter(Boolean).join(" · ") || null,
    genres: show.genres,
  });
  // Seasons and episodes read as separate items: "6 seasons · 60 episodes".
  const bits = metaBits.flatMap((b) => (b.includes(" · ") ? b.split(" · ") : [b]));
  const status = statusLabel(show.status);
  const facts = ([
    show.createdBy.length ? { key: "cre", label: "Created by", value: <PeopleLinks people={show.createdBy} /> } : null,
    show.networks.length ? { key: "net", label: show.networks.length > 1 ? "Networks" : "Network", value: show.networks.map((n) => n.name).join(", ") } : null,
    status ? { key: "sta", label: "Status", value: status } : null,
    show.episodeRunTime ? { key: "run", label: "Episode length", value: `${show.episodeRunTime} min`, sub: "Typical" } : null,
    show.originalLanguage ? { key: "lang", label: "Original language", value: langName(show.originalLanguage), sub: show.originalName && show.originalName !== show.name ? show.originalName : undefined } : null,
    extras?.studios.length ? { key: "stu", label: extras.studios.length > 1 ? "Studios" : "Studio", value: extras.studios.join(", ") } : null,
  ] as (FactItem | null)[]).filter((f): f is FactItem => !!f);
  const run = heroRunLine(show);
  const empty = whereEmpty(show);
  const links = [
    show.rtUrl && { href: `https://www.rottentomatoes.com${show.rtUrl}`, label: "Rotten Tomatoes" },
    show.imdbId && { href: `https://www.imdb.com/title/${show.imdbId}/`, label: "IMDb" },
    { href: `https://www.themoviedb.org/tv/${show.tmdbId}/watch?locale=US`, label: "TMDB" },
    extras?.homepage && { href: extras.homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);

  const where = <WhereToWatch where={show.where} homeDate={null} mine={mine} emptyNote={empty} />;
  return (
    <DetailLayout
      theme={showThemeOf(show)}
      title={show.name}
      tagline={show.tagline}
      posterPath={show.posterPath}
      backdropPath={show.backdropPath}
      posterColor={show.posterColor}
      top={ratingsPending ? <RatingsRefresh /> : null}
      pinned={backdropVariant}
      metaLine={
        <>
          {show.contentRating && (
            <li>
              <span title="TV Parental Guidelines rating" className="inline-block rounded-[4px] border border-fg-3 px-1.5 py-1 align-[1px] text-xs font-semibold leading-none text-fg-2">
                {show.contentRating}
              </span>
            </li>
          )}
          {bits.map((b, i) => (
            <li key={b} data-dot={i > 0 ? "" : undefined}>
              {b}
            </li>
          ))}
        </>
      }
      status={
        <>
          <HeroStatus show={show} />
          {/* Where the show is in its run: the TV counterpart of the movie page's "Part 2 of the X series" line. */}
          {run && <p data-run className="mt-2 text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">{run}</p>}
        </>
      }
      actions={
        <>
          <ScoreRow movie={show} />
          <MyRating tmdbId={show.tmdbId} media="tv" friendsAverage={friendsAverage} />
          <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 min-[701px]:flex min-[701px]:flex-wrap min-[701px]:gap-x-4 min-[701px]:gap-y-2">
            {trailerKey && (
              <TrailerButton videoKey={trailerKey} title={show.name} syncUrl className="btn btn-primary max-[700px]:col-span-2 max-[700px]:h-12 max-[700px]:w-full">
                <Play className="size-3.5" />
                Watch trailer
              </TrailerButton>
            )}
            <PageShelfButton tmdbId={show.tmdbId} media="tv" />
            <PageListButton tmdbId={show.tmdbId} media="tv" />
            <div className="flex empty:hidden max-[700px]:col-span-2 min-[701px]:contents">{bell}</div>
            {show.imdbId && (
              <a href={`https://www.imdb.com/title/${show.imdbId}/`} target="_blank" rel="noopener noreferrer" className="btn btn-text max-[700px]:hidden">
                IMDb
                <ChevronRight className="-ml-1 size-4" />
              </a>
            )}
          </div>
        </>
      }
      whereCompact={
        <>
          {where}
          <p className="mt-4 text-xs text-fg-3">{CREDIT}</p>
        </>
      }
      main={
        <>
          <MyReview tmdbId={show.tmdbId} media="tv" defaultVisibility={defaultReviewVisibility} />
          {friends}
          {lists}

          {show.overview && (
            <section>
              <SectionTitle>Overview</SectionTitle>
              <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{show.overview}</p>
            </section>
          )}

          {seasons}

          <FactGrid facts={facts} />

          {extras && <CastSection cast={extras.cast} note="Series regulars" />}
        </>
      }
      side={
        <>
          <div className="max-[1179px]:hidden">
            <WhereToWatch where={show.where} homeDate={null} mine={mine} emptyNote={empty} />
          </div>
          <AirDates show={show} />
          <Ratings movie={show} />
          <LinkSection links={links} />
          <p className="mt-8 border-t border-line pt-6 text-xs text-fg-3 max-[1179px]:hidden">{CREDIT}</p>
        </>
      }
      below={
        similar.length > 0 && (
          <SimilarRail note="Available to watch now">
            {similar.map((s) => (
              <SimilarItem key={s.tmdbId}>
                <ShowCard show={s} />
              </SimilarItem>
            ))}
          </SimilarRail>
        )
      }
    />
  );
}
