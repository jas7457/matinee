import type { BackdropVariant } from "@/lib/backdrop-lab";
import { comingLine } from "@/lib/coming-soon";
import { metaItems } from "@/lib/detail-layout";
import { fmtDate, fmtRuntime, fmtUsd, langName, todayUS } from "@/lib/format";
import { releaseStatus, type ReleaseStatus } from "@/lib/movie-status";
import type { MovieDetail, MovieItem } from "@/lib/movies-query";
import type { MovieExtras } from "@/lib/tmdb-extras";
import { ChevronRight, Play } from "../icons";
import { MovieCard } from "../movie-card";
import { MyRating, MyReview } from "../my-take";
import { PageListButton } from "../lists/add-to-list";
import { PageShelfButton } from "../shelf-menu";
import { TrailerButton } from "../trailer-modal";
import { SideRest, WhereToWatch } from "./cards";
import { CastSection, DetailLayout, FactGrid, PeopleLinks, SectionTitle, SimilarItem, SimilarRail, themeOf } from "./layout";
import { HeroStatus } from "./hero-status";
import { ScoreRow } from "./score-row";
import { RatingsRefresh } from "./ratings-refresh";

export { SectionTitle };

/** The page's per-poster theme (CSS variables + resolved colors). The header uses its accent too. */
export const movieThemeOf = (movie: Pick<MovieDetail, "posterPalette" | "posterColor">) => themeOf(movie);

const OFFER_TYPE = { stream: "flatrate", free: "free", rent: "rent", buy: "buy" } as const;

/** Where this movie stands right now, from our data (services, US dates, theaters flag) and TMDB's own release date. */
export function releaseStatusOf(movie: MovieDetail, extras: MovieExtras | null, today = todayUS()): ReleaseStatus {
  return releaseStatus({
    offerTypes: movie.where.map((g) => OFFER_TYPE[g.type]),
    usTheatricalDate: movie.usTheatricalDate,
    usDigitalDate: movie.usDigitalDate,
    usPhysicalDate: movie.usPhysicalDate,
    mdblistDigitalDate: movie.mdblistDigitalDate,
    inTheaters: movie.inTheaters,
    upcomingHome: movie.upcomingHome,
    tmdbReleaseDate: extras?.releaseDate ?? null,
    today,
  });
}

export function MovieDetailView({
  movie,
  extras,
  similar: similarRaw,
  mine = [],
  friends,
  lists,
  series,
  seriesLine,
  friendsAverage,
  defaultReviewVisibility,
  ratingsPending = false,
  backdropVariant = null,
}: {
  movie: MovieDetail;
  extras: MovieExtras | null;
  similar: MovieItem[];
  mine?: string[];
  /** The "Friends" section (signed-in users with friends), rendered by the page. */
  friends?: React.ReactNode;
  /** "Lists with this movie", rendered by the page. */
  lists?: React.ReactNode;
  /** "The Becky series" row (before More like this) and the "Part 2 of the Becky series" line under the title facts, rendered by the page. */
  series?: React.ReactNode;
  seriesLine?: React.ReactNode;
  friendsAverage?: { stars: number; count: number } | null;
  defaultReviewVisibility?: "private" | "friends" | "public";
  /** Scores are being fetched in the background: look again shortly. */
  ratingsPending?: boolean;
  /** Design lab only (`?backdrop=soft|medium|strong`): pinned backdrop. Null = off. */
  backdropVariant?: BackdropVariant | null;
}) {
  // One date format in "More like this" (cards otherwise say "Jul 25" for this year and "Apr 8, 2025" for older ones).
  const similar = similarRaw.map((m) => ({ ...m, homeLabel: m.homeReleaseDate ? fmtDate(m.homeReleaseDate) : m.homeLabel }));
  const runtime = fmtRuntime(movie.runtime);
  const today = todayUS();
  const status = releaseStatusOf(movie, extras, today);
  const year = (movie.usTheatricalDate ?? movie.homeReleaseDate ?? extras?.releaseDate)?.slice(0, 4);
  // "At home" is our best guess (it falls back to the theatrical date): only show it for a movie that is, or is dated to be, at home.
  const hasHomeDate = !!(movie.usDigitalDate || movie.usPhysicalDate || movie.mdblistDigitalDate);
  const homeDate = status.kind === "streaming" || hasHomeDate ? movie.homeReleaseDate : null;
  // Coming soon: the announced dates we know, e.g. "In theaters Dec 4 · On Netflix Dec 18".
  const soonDates = [
    movie.usTheatricalDate && movie.usTheatricalDate > today ? comingLine("theaters", movie.usTheatricalDate, null) : null,
    movie.upcomingHome && movie.upcomingHome.date > today ? comingLine("home", movie.upcomingHome.date, movie.upcomingHome.serviceName) : null,
  ].filter(Boolean);
  const whereEmpty =
    status.kind === "theaters"
      ? "In theaters now. We’ll list where to watch once it’s at home."
      : status.kind === "coming" && status.out
        ? `${status.outText ?? "Out today"}. We’ll list where to watch once it’s on a service.`
      : status.kind === "coming"
        ? soonDates.length ? `Not out yet. ${soonDates.join(" · ")}.` : `Not out yet. Coming ${fmtDate(status.date)}.`
        : undefined;
  const lang = extras?.originalLanguage ?? movie.originalLanguage;
  const metaBits = metaItems({ year, runtime, genres: movie.genres });

  const facts = [
    extras?.directors.length ? { key: "dir", label: extras.directors.length > 1 ? "Directors" : "Director", value: <PeopleLinks people={extras.directors} /> } : null,
    extras?.writers.length ? { key: "wri", label: extras.writers.length > 1 ? "Writers" : "Writer", value: <PeopleLinks people={extras.writers} /> } : null,
    extras?.studios.length ? { key: "stu", label: "Studio", value: extras.studios.join(", ") } : null,
    lang ? { key: "lang", label: "Original language", value: langName(lang), sub: extras?.originalTitle ?? undefined } : null,
    extras?.budget ? { key: "bud", label: "Budget", value: fmtUsd(extras.budget) } : null,
    extras?.revenue ? { key: "rev", label: "Box office", value: fmtUsd(extras.revenue), sub: extras.budget ? `${(extras.revenue / extras.budget).toFixed(1)}× its budget` : undefined } : null,
  ].filter((f): f is NonNullable<typeof f> => !!f);
  const theme = movieThemeOf(movie);

  return (
    <DetailLayout
      theme={theme}
      title={movie.title}
      tagline={extras?.tagline ?? null}
      posterPath={movie.posterPath}
      backdropPath={movie.backdropPath}
      posterColor={movie.posterColor}
      top={ratingsPending ? <RatingsRefresh /> : null}
      pinned={backdropVariant}
      metaLine={
        <>
          {extras?.certification && (
            <li>
              <span title="MPA rating" className="inline-block rounded-[4px] border border-fg-3 px-1.5 py-1 align-[1px] text-xs font-semibold leading-none text-fg-2">
                {extras.certification}
              </span>
            </li>
          )}
          {metaBits.map((b, i) => (
            <li key={b} data-dot={i > 0 ? "" : undefined}>
              {b}
            </li>
          ))}
        </>
      }
      status={
        <>
          <HeroStatus status={status} where={movie.where} />
          {seriesLine}
        </>
      }
      actions={
        <>
          <ScoreRow movie={movie} />
          <MyRating tmdbId={movie.tmdbId} friendsAverage={friendsAverage} />
          <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 min-[701px]:flex min-[701px]:flex-wrap min-[701px]:gap-x-4 min-[701px]:gap-y-2">
            {extras?.trailerKey && (
              <TrailerButton videoKey={extras.trailerKey} title={movie.title} syncUrl className="btn btn-primary max-[700px]:col-span-2 max-[700px]:h-12 max-[700px]:w-full">
                <Play className="size-3.5" />
                Watch trailer
              </TrailerButton>
            )}
            <PageShelfButton tmdbId={movie.tmdbId} />
            <PageListButton tmdbId={movie.tmdbId} />
            {movie.imdbId && (
              <a href={`https://www.imdb.com/title/${movie.imdbId}/`} target="_blank" rel="noopener noreferrer" className="btn btn-text max-[700px]:hidden">
                IMDb
                <ChevronRight className="-ml-1 size-4" />
              </a>
            )}
          </div>
        </>
      }
      whereCompact={<WhereToWatch where={movie.where} homeDate={homeDate} mine={mine} credit theaters={movie} emptyNote={whereEmpty} />}
      main={
        <>
          <MyReview tmdbId={movie.tmdbId} defaultVisibility={defaultReviewVisibility} />
          {friends}
          {lists}

          {movie.overview && (
            <section>
              <SectionTitle>Overview</SectionTitle>
              <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{movie.overview}</p>
            </section>
          )}

          <FactGrid facts={facts} />

          {extras && <CastSection cast={extras.cast} note={`${extras.cast.length} billed`} />}
        </>
      }
      side={
        <>
          <div className="max-[1179px]:hidden">
            <WhereToWatch where={movie.where} homeDate={homeDate} mine={mine} theaters={movie} emptyNote={whereEmpty} />
          </div>
          <SideRest movie={{ ...movie, homeReleaseDate: homeDate }} homepage={extras?.homepage ?? null} />
        </>
      }
      below={
        <>
          {series}
          {similar.length > 0 && (
            <SimilarRail note="Available to watch now">
              {similar.map((m) => (
                <SimilarItem key={m.tmdbId}>
                  <MovieCard movie={m} />
                </SimilarItem>
              ))}
            </SimilarRail>
          )}
        </>
      }
    />
  );
}
