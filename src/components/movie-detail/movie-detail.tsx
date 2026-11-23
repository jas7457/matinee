import Link from "next/link";
import { fmtRuntime, fmtUsd, langName } from "@/lib/format";
import { buildMovieTheme } from "@/lib/movie-theme";
import type { MovieDetail, MovieItem } from "@/lib/movies-query";
import type { MovieExtras } from "@/lib/tmdb-extras";
import { ArrowLeft, Building, External, Globe, Pen, Play, Ticket, User, Wallet } from "../icons";
import { MovieCard } from "../movie-card";
import { TrailerButton } from "../trailer-modal";
import { LinksCard, MoreRatings, ReleaseTimeline, WhereToWatch } from "./cards";
import { PosterBox } from "./poster-box";
import { ScoreRow } from "./score-row";

const IMG = "https://image.tmdb.org/t/p";

function SectionTitle({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 font-serif text-[30px] font-normal leading-none text-[var(--heading)] min-[701px]:text-[34px]">
      {children}
      {note && <small className="font-sans text-sm font-normal text-fg-3">{note}</small>}
    </h2>
  );
}

function Fact({ icon, label, children, sub }: { icon: React.ReactNode; label: string; children: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-s1 px-[18px] pb-4 pt-[15px] shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]">
      <dt className="flex items-center gap-1.5 text-[12.5px] text-fg-3 [&_svg]:size-3.5">
        <span className="text-accent">{icon}</span>
        {label}
      </dt>
      <dd className="mt-1.5 text-[15.5px] font-medium leading-snug">
        {children}
        {sub && <small className="mt-0.5 block text-[12.5px] font-normal text-fg-3">{sub}</small>}
      </dd>
    </div>
  );
}

export function MovieDetailView({ movie, extras, similar }: { movie: MovieDetail; extras: MovieExtras | null; similar: MovieItem[] }) {
  const runtime = fmtRuntime(movie.runtime);
  const year = (movie.usTheatricalDate ?? movie.homeReleaseDate)?.slice(0, 4);
  const lang = extras?.originalLanguage ?? movie.originalLanguage;
  const metaBits = [year, runtime, lang ? langName(lang) : null].filter(Boolean);

  const facts = [
    extras?.directors.length ? { key: "dir", icon: <User />, label: extras.directors.length > 1 ? "Directors" : "Director", value: extras.directors.join(", ") } : null,
    extras?.writers.length ? { key: "wri", icon: <Pen />, label: extras.writers.length > 1 ? "Writers" : "Writer", value: extras.writers.join(", ") } : null,
    extras?.studios.length ? { key: "stu", icon: <Building />, label: "Studio", value: extras.studios.join(", ") } : null,
    lang ? { key: "lang", icon: <Globe />, label: "Original language", value: langName(lang), sub: extras?.originalTitle ?? undefined } : null,
    extras?.budget ? { key: "bud", icon: <Wallet />, label: "Budget", value: fmtUsd(extras.budget) } : null,
    extras?.revenue ? { key: "rev", icon: <Ticket />, label: "Box office", value: fmtUsd(extras.revenue), sub: extras.budget ? `${(extras.revenue / extras.budget).toFixed(1)}× its budget` : undefined } : null,
  ].filter((f): f is NonNullable<typeof f> => !!f);

  const theme = buildMovieTheme(movie.posterPalette ?? (movie.posterColor ? { dominant: movie.posterColor, accent: movie.posterColor, shadow: "#141827" } : null));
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
        <div className="wrap relative pt-[72px] min-[701px]:pt-[96px]">
          <Link href="/" className="inline-flex h-[34px] items-center gap-1.5 rounded-xl border border-line-2 bg-bg/70 pl-2 pr-3.5 text-sm font-medium backdrop-blur-sm transition-colors hover:border-line-3 hover:bg-s1 min-[701px]:h-[38px]">
            <ArrowLeft className="size-[18px]" />
            At Home
          </Link>
        </div>
      </div>

      <div data-stage className="wrap stage">
       <div className="st-left">
        <div className="st-poster">
          <PosterBox title={movie.title} posterPath={movie.posterPath} color={movie.posterColor} />
        </div>

        <div className="st-title">
          <h1 className={`text-balance font-serif font-normal leading-[0.96] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)] max-[700px]:text-[34px] ${long}`}>{movie.title}</h1>
          {extras?.tagline && <p className="mt-2.5 font-serif text-[19px] italic leading-[1.2] text-fg-2 [text-shadow:0_1px_14px_rgb(0_0_0/0.6)] min-[701px]:mt-3 min-[701px]:text-[26px]">{extras.tagline}</p>}
        </div>

        <div className="st-meta">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[14.5px] font-medium min-[701px]:text-[15.5px]">
            {extras?.certification && (
              <span title="MPA rating" className="rounded-[5px] border-[1.5px] border-fg-2 px-2 py-[5px] text-[13px] font-bold leading-none">
                {extras.certification}
              </span>
            )}
            {metaBits.map((b, i) => (
              <span key={i} className="inline-flex items-center gap-3">
                {i > 0 && <i aria-hidden className="size-[3px] rounded-full bg-fg-3" />}
                {b}
              </span>
            ))}
          </div>
          {movie.genres.length > 0 && (
            <ul className="mt-3.5 flex flex-wrap gap-2">
              {movie.genres.map((g) => (
                <li key={g} className="rounded-[9px] border border-line-2 bg-bg/70 px-3 py-1.5 text-[13.5px] font-medium">
                  {g}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="st-actions">
          <ScoreRow movie={movie} />
          <div className="mt-5 flex flex-wrap gap-2.5 max-[700px]:grid max-[700px]:grid-cols-2">
            {extras?.trailerKey && (
              <TrailerButton
                videoKey={extras.trailerKey}
                title={movie.title}
                syncUrl
                className="inline-flex h-[50px] items-center justify-center gap-2.5 rounded-[13px] bg-accent px-6 text-[15px] font-semibold text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.28),0_8px_20px_-8px_color-mix(in_srgb,var(--accent)_70%,transparent)] transition-[filter] hover:brightness-110 max-[700px]:h-12 max-[700px]:px-3"
              >
                <Play className="size-4" />
                Watch trailer
              </TrailerButton>
            )}
            {movie.imdbId && (
              <a
                href={`https://www.imdb.com/title/${movie.imdbId}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-[50px] items-center justify-center gap-2.5 rounded-[13px] border border-line-2 bg-s2 px-6 text-[15px] font-semibold transition-colors hover:border-line-3 hover:bg-s3 max-[700px]:h-12 max-[700px]:px-3"
              >
                IMDb page
                <External className="size-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="st-main space-y-10">
          {movie.overview && (
            <section>
              <SectionTitle>Overview</SectionTitle>
              <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{movie.overview}</p>
            </section>
          )}

          {facts.length > 0 && (
            <section aria-label="Facts">
              <dl className="grid grid-cols-2 gap-2.5 min-[701px]:grid-cols-3">
                {facts.map((f) => (
                  <Fact key={f.key} icon={f.icon} label={f.label} sub={f.sub}>
                    {f.value}
                  </Fact>
                ))}
              </dl>
            </section>
          )}

          {extras && extras.cast.length > 0 && (
            <section>
              <SectionTitle note={`${extras.cast.length} billed`}>Cast</SectionTitle>
              <ul className="grid gap-2.5 min-[701px]:grid-cols-2">
                {extras.cast.map((c) => (
                  <li key={c.id} className="flex items-center gap-3.5 rounded-2xl border border-line bg-s1 p-[9px] transition-[background-color,border-color,transform] duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-line-2 hover:bg-s2">
                    <div className="grid h-[78px] w-[62px] shrink-0 place-items-center overflow-hidden rounded-[10px] bg-s3 text-fg-3 shadow-[0_0_0_1px_rgb(255_255_255/0.08)]">
                      {c.profilePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`${IMG}/w185${c.profilePath}`} alt={c.name} loading="lazy" className="size-full object-cover [object-position:center_20%]" />
                      ) : (
                        <User className="size-6" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <b className="block text-[15px] font-semibold leading-tight">{c.name}</b>
                      {c.character && <span className="mt-[3px] block text-[13px] leading-snug text-fg-3">{c.character}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
       </div>

        <aside className="st-side grid gap-[18px] min-[701px]:max-[1179px]:grid-cols-2 min-[701px]:max-[1179px]:items-start">
          <div className="min-[701px]:max-[1179px]:col-span-2">
            <WhereToWatch where={movie.where} homeDate={movie.homeReleaseDate} />
          </div>
          <ReleaseTimeline theatrical={movie.usTheatricalDate} home={movie.homeReleaseDate} />
          <MoreRatings movie={movie} />
          <LinksCard movie={movie} homepage={extras?.homepage ?? null} />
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
