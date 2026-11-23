import { factSpans, factSpans2, metaItems } from "@/lib/detail-layout";
import { fmtDate, fmtRuntime, fmtUsd, langName } from "@/lib/format";
import { buildMovieTheme } from "@/lib/movie-theme";
import type { MovieDetail, MovieItem } from "@/lib/movies-query";
import type { MovieExtras } from "@/lib/tmdb-extras";
import { ChevronRight, Play, User } from "../icons";
import { MovieCard } from "../movie-card";
import { MyTake } from "../my-take";
import { PageShelfButton } from "../shelf-menu";
import { TrailerButton } from "../trailer-modal";
import { SideRest, WhereToWatch } from "./cards";
import { PosterBox } from "./poster-box";
import { ScoreRow } from "./score-row";

const IMG = "https://image.tmdb.org/t/p";

function SectionTitle({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
      {children}
      {note && <small className="text-sm font-normal tracking-normal text-fg-3">{note}</small>}
    </h2>
  );
}

/** Grid column spans, as full class names (Tailwind only sees whole strings). */
const SPAN6 = { 2: "min-[701px]:col-span-2", 3: "min-[701px]:col-span-3", 6: "min-[701px]:col-span-6" } as const;
const SPAN2 = { 1: "col-span-1", 2: "col-span-2" } as const;

/** One fact: a hairline on top, label over value. No box, no icon. */
function Fact({ label, children, sub, className = "" }: { label: string; children: React.ReactNode; sub?: string; className?: string }) {
  return (
    <div className={`min-w-0 border-t border-line-2 py-3.5 ${className}`}>
      <dt className="text-[13px] text-fg-3">{label}</dt>
      <dd className="mt-1 text-[15px] font-medium leading-snug">
        {children}
        {sub && <small className="mt-0.5 block text-[13px] font-normal text-fg-3">{sub}</small>}
      </dd>
    </div>
  );
}

/** The page's per-poster theme (CSS variables + resolved colors). The header uses its accent too. */
export const movieThemeOf = (movie: Pick<MovieDetail, "posterPalette" | "posterColor">) =>
  buildMovieTheme(movie.posterPalette ?? (movie.posterColor ? { dominant: movie.posterColor, accent: movie.posterColor, shadow: "#141827" } : null));

export function MovieDetailView({
  movie,
  extras,
  similar: similarRaw,
  mine = [],
  friends,
  friendsAverage,
  defaultReviewVisibility,
}: {
  movie: MovieDetail;
  extras: MovieExtras | null;
  similar: MovieItem[];
  mine?: string[];
  /** The "Friends" section (signed-in users with friends), rendered by the page. */
  friends?: React.ReactNode;
  friendsAverage?: { stars: number; count: number } | null;
  defaultReviewVisibility?: "private" | "friends" | "public";
}) {
  // One date format in "More like this" (cards otherwise say "Jul 25" for this year and "Apr 8, 2025" for older ones).
  const similar = similarRaw.map((m) => ({ ...m, homeLabel: m.homeReleaseDate ? fmtDate(m.homeReleaseDate) : m.homeLabel }));
  const runtime = fmtRuntime(movie.runtime);
  const year = (movie.usTheatricalDate ?? movie.homeReleaseDate)?.slice(0, 4);
  const lang = extras?.originalLanguage ?? movie.originalLanguage;
  const metaBits = metaItems({ year, runtime, genres: movie.genres });

  const facts = [
    extras?.directors.length ? { key: "dir", label: extras.directors.length > 1 ? "Directors" : "Director", value: extras.directors.join(", ") } : null,
    extras?.writers.length ? { key: "wri", label: extras.writers.length > 1 ? "Writers" : "Writer", value: extras.writers.join(", ") } : null,
    extras?.studios.length ? { key: "stu", label: "Studio", value: extras.studios.join(", ") } : null,
    lang ? { key: "lang", label: "Original language", value: langName(lang), sub: extras?.originalTitle ?? undefined } : null,
    extras?.budget ? { key: "bud", label: "Budget", value: fmtUsd(extras.budget) } : null,
    extras?.revenue ? { key: "rev", label: "Box office", value: fmtUsd(extras.revenue), sub: extras.budget ? `${(extras.revenue / extras.budget).toFixed(1)}× its budget` : undefined } : null,
  ].filter((f): f is NonNullable<typeof f> => !!f);
  const spans6 = factSpans(facts.length);
  const spans2 = factSpans2(facts.length);

  const theme = movieThemeOf(movie);
  const t = theme.solid.dominant;
  const long = movie.title.length > 28 ? "text-[clamp(28px,3.4vw,50px)]" : movie.title.length > 18 ? "text-[clamp(34px,4.4vw,62px)]" : "text-[clamp(36px,5.4vw,76px)]";

  return (
    <article style={{ ...theme.vars, "--tone": t } as React.CSSProperties} className="relative isolate overflow-clip">
      {/* Page-wide wash: the poster, blurred to a mood and darkened, dissolving into the page color as you scroll down. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[min(1700px,100%)] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,rgb(0_0_0/0.6)_42%,transparent_100%)]">
        {movie.posterPath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w342${movie.posterPath}`} alt="" className="absolute inset-0 size-full scale-[1.6] object-cover opacity-90 [filter:blur(64px)_saturate(1.5)_brightness(0.55)]" />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: [
              "radial-gradient(900px 700px at 12% 14%, color-mix(in srgb, var(--dominant) 24%, transparent), transparent 70%)",
              "radial-gradient(800px 640px at 92% 36%, color-mix(in srgb, var(--accent) 15%, transparent), transparent 70%)",
              "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 55%, transparent), transparent 85%)",
            ].join(","),
          }}
        />
      </div>

      {/* Hero: fixed height per breakpoint, so the poster and title never move with the artwork's size. The header floats over it. */}
      <div className="relative z-[1] h-[360px] min-[701px]:h-[512px] min-[1180px]:h-[592px]">
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,#000_0%,#000_52%,transparent_100%)]">
          {movie.backdropPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${IMG}/w1280${movie.backdropPath}`} alt="" className="absolute inset-0 size-full object-cover [object-position:50%_22%]" />
          ) : (
            <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--dominant) 40%, var(--shadow-tone)), var(--shadow-tone))" }} />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: [
                "linear-gradient(180deg, color-mix(in srgb, var(--shadow-tone) 50%, transparent) 0, transparent 140px)",
                "linear-gradient(90deg, color-mix(in srgb, var(--shadow-tone) 90%, transparent) 0%, color-mix(in srgb, var(--shadow-tone) 58%, transparent) 40%, color-mix(in srgb, var(--shadow-tone) 6%, transparent) 78%)",
              ].join(","),
            }}
          />
        </div>
      </div>

      <div data-stage className="wrap stage">
       <div className="st-left">
        <div className="st-poster">
          <PosterBox title={movie.title} posterPath={movie.posterPath} color={movie.posterColor} />
        </div>

        <div className="st-title">
          <h1 className={`text-balance font-serif font-normal leading-[0.96] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)] max-[700px]:text-[34px] ${long}`}>{movie.title}</h1>
          {extras?.tagline && <p className="mt-2.5 font-serif text-[17px] italic leading-[1.3] text-fg-2 [text-shadow:0_1px_14px_rgb(0_0_0/0.6)] min-[701px]:mt-3">{extras.tagline}</p>}
        </div>

        <div className="st-meta">
          <div className="meta-line text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
            <ul>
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
            </ul>
          </div>
        </div>

        <div className="st-actions">
          <ScoreRow movie={movie} />
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            {extras?.trailerKey && (
              <TrailerButton videoKey={extras.trailerKey} title={movie.title} syncUrl className="btn btn-primary">
                <Play className="size-3.5" />
                Watch trailer
              </TrailerButton>
            )}
            <PageShelfButton tmdbId={movie.tmdbId} />
            {movie.imdbId && (
              <a href={`https://www.imdb.com/title/${movie.imdbId}/`} target="_blank" rel="noopener noreferrer" className="btn btn-text">
                IMDb
                <ChevronRight className="-ml-1 size-4" />
              </a>
            )}
          </div>
        </div>

        {/* Below 1180px the sidebar column is gone: "where to watch" comes right after the buttons, before the overview. */}
        <div className="st-where min-[1180px]:hidden">
          <WhereToWatch where={movie.where} homeDate={movie.homeReleaseDate} mine={mine} credit theaters={movie} />
        </div>

        <div className="st-main space-y-10">
          <MyTake tmdbId={movie.tmdbId} friendsAverage={friendsAverage} defaultVisibility={defaultReviewVisibility} />
          {friends}

          {movie.overview && (
            <section>
              <SectionTitle>Overview</SectionTitle>
              <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{movie.overview}</p>
            </section>
          )}

          {facts.length > 0 && (
            <section aria-label="Facts">
              <dl className="grid grid-cols-2 gap-x-6 min-[701px]:grid-cols-6 min-[701px]:gap-x-8">
                {facts.map((f, i) => (
                  <Fact key={f.key} label={f.label} sub={f.sub} className={`${SPAN2[spans2[i] as 1 | 2]} ${SPAN6[spans6[i] as 2 | 3 | 6]}`}>
                    {f.value}
                  </Fact>
                ))}
              </dl>
            </section>
          )}

          {extras && extras.cast.length > 0 && (
            <section>
              <SectionTitle note={`${extras.cast.length} billed`}>Cast</SectionTitle>
              {/* A swipeable rail of round photos on a phone, three columns from 701px. No boxes, no hover (nothing to open). */}
              <ul className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 min-[701px]:mx-0 min-[701px]:grid min-[701px]:grid-cols-3 min-[701px]:gap-x-8 min-[701px]:gap-y-6 min-[701px]:overflow-visible min-[701px]:px-0 min-[701px]:pb-0">
                {extras.cast.map((c) => (
                  <li key={c.id} className="w-[76px] min-w-0 shrink-0 text-center min-[701px]:flex min-[701px]:w-auto min-[701px]:items-center min-[701px]:gap-4 min-[701px]:text-left">
                    <div className="mx-auto grid size-[72px] shrink-0 place-items-center overflow-hidden rounded-full bg-s3 text-fg-3 ring-1 ring-white/10 min-[701px]:mx-0 min-[701px]:size-16">
                      {c.profilePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`${IMG}/w185${c.profilePath}`} alt="" loading="lazy" className="size-full object-cover [object-position:center_20%]" />
                      ) : (
                        <User className="size-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <b className="mt-2 line-clamp-2 text-xs font-medium leading-tight min-[701px]:mt-0 min-[701px]:line-clamp-none min-[701px]:text-[15px] min-[701px]:font-semibold">{c.name}</b>
                      {c.character && <span className="mt-0.5 line-clamp-1 text-xs leading-tight text-fg-3 min-[701px]:mt-[3px] min-[701px]:line-clamp-2 min-[701px]:text-[13px] min-[701px]:leading-snug">{c.character}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
       </div>

        {/* No panel: sections separated by space and hairlines. From 1180px it is the right-hand column (it stays in view on tall screens). */}
        <aside className="st-side">
          <div className="[@media(min-width:1180px)_and_(min-height:900px)]:sticky [@media(min-width:1180px)_and_(min-height:900px)]:top-6">
            <div className="max-[1179px]:hidden">
              <WhereToWatch where={movie.where} homeDate={movie.homeReleaseDate} mine={mine} theaters={movie} />
            </div>
            <SideRest movie={movie} homepage={extras?.homepage ?? null} />
          </div>
        </aside>
      </div>

      {similar.length > 0 && (
        <section className="mt-12" aria-labelledby="more-like-this">
          <div className="wrap">
            <SectionTitle note="Available to watch now">
              <span id="more-like-this">More like this</span>
            </SectionTitle>
          </div>
          <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
            <li aria-hidden className="rail-gutter" />
            {similar.map((m) => (
              <li key={m.tmdbId} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">
                <MovieCard movie={m} />
              </li>
            ))}
            <li aria-hidden className="rail-gutter" />
          </ul>
        </section>
      )}
    </article>
  );
}
