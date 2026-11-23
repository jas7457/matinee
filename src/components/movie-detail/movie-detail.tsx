import Link from "next/link";
import { fmtDate, fmtRuntime, fmtUsd, langName } from "@/lib/format";
import type { MovieDetail, MovieItem } from "@/lib/movies-query";
import type { MovieExtras } from "@/lib/tmdb-extras";
import { ArrowLeft, Building, External, Globe, Pen, Play, Ticket, User, Wallet } from "../icons";
import { MovieCard } from "../movie-card";
import { LinksCard, MoreRatings, ReleaseTimeline, WhereToWatch } from "./cards";
import { PosterBox } from "./poster-box";
import { ScoreStrip } from "./score-strip";

const IMG = "https://image.tmdb.org/t/p";

function SectionTitle({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 font-serif text-[30px] font-normal leading-none min-[701px]:text-[34px]">
      {children}
      {note && <small className="font-sans text-sm font-normal text-fg-3">{note}</small>}
    </h2>
  );
}

function Fact({ icon, label, children, sub }: { icon: React.ReactNode; label: string; children: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-s1 px-[18px] pb-4 pt-[15px] shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]">
      <dt className="flex items-center gap-1.5 text-[12.5px] text-fg-3 [&_svg]:size-3.5">
        {icon}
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
  const tone = movie.posterColor ?? "#8f9bb3";
  const metaBits = [year, runtime, lang ? langName(lang) : null].filter(Boolean);

  const facts = [
    extras?.directors.length ? { key: "dir", icon: <User />, label: extras.directors.length > 1 ? "Directors" : "Director", value: extras.directors.join(", ") } : null,
    extras?.writers.length ? { key: "wri", icon: <Pen />, label: extras.writers.length > 1 ? "Writers" : "Writer", value: extras.writers.join(", ") } : null,
    extras?.studios.length ? { key: "stu", icon: <Building />, label: "Studio", value: extras.studios.join(", ") } : null,
    lang ? { key: "lang", icon: <Globe />, label: "Original language", value: langName(lang), sub: extras?.originalTitle ?? undefined } : null,
    extras?.budget ? { key: "bud", icon: <Wallet />, label: "Budget", value: fmtUsd(extras.budget) } : null,
    extras?.revenue ? { key: "rev", icon: <Ticket />, label: "Box office", value: fmtUsd(extras.revenue), sub: extras.budget ? `${(extras.revenue / extras.budget).toFixed(1)}× its budget` : undefined } : null,
  ].filter((f): f is NonNullable<typeof f> => !!f);

  return (
    <article style={{ "--tone": tone } as React.CSSProperties}>
      {/* Hero: the backdrop dissolves into the page */}
      <div className="relative h-[300px] overflow-hidden min-[701px]:h-[440px] min-[1180px]:h-[520px]">
        {movie.backdropPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w1280${movie.backdropPath}`} alt="" className="absolute inset-0 size-full object-cover [object-position:50%_22%]" />
        ) : (
          <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--tone) 45%, var(--bg)), var(--bg))" }} />
        )}
        <div
          className="absolute inset-0"
          style={{
            // Top layer first: the bottom fade must end in the page color so there's no seam under the artwork.
            background: [
              "linear-gradient(0deg, var(--bg) 0%, color-mix(in srgb, var(--bg) 82%, transparent) 16%, transparent 56%)",
              "linear-gradient(180deg, color-mix(in srgb, var(--bg) 60%, transparent) 0, transparent 120px)",
              "linear-gradient(90deg, color-mix(in srgb, var(--bg) 92%, transparent) 0%, color-mix(in srgb, var(--bg) 62%, transparent) 40%, color-mix(in srgb, var(--bg) 8%, transparent) 78%)",
              "radial-gradient(70% 90% at 12% 85%, color-mix(in srgb, var(--tone) 22%, transparent), transparent 70%)",
            ].join(","),
          }}
        />
        <div className="wrap relative pt-[18px] min-[701px]:pt-[22px]">
          <Link href="/" className="inline-flex h-[34px] items-center gap-1.5 rounded-xl border border-line-2 bg-bg/80 pl-2 pr-3.5 text-sm font-medium transition-colors hover:border-line-3 hover:bg-s1 min-[701px]:h-[38px]">
            <ArrowLeft className="size-[18px]" />
            At Home
          </Link>
        </div>
      </div>

      <div data-stage className="wrap stage">
        <div className="st-poster">
          <PosterBox title={movie.title} posterPath={movie.posterPath} color={movie.posterColor} />
        </div>

        <div className="st-title">
          <h1 className="text-balance font-serif text-[clamp(36px,5.4vw,76px)] font-normal leading-[0.96] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)] max-[700px]:text-[36px]">{movie.title}</h1>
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
          <ScoreStrip movie={movie} />
          <div className="mt-4 flex flex-wrap gap-2.5 max-[700px]:grid max-[700px]:grid-cols-2">
            {extras?.trailerKey && (
              <a
                href={`https://www.youtube.com/watch?v=${extras.trailerKey}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-[50px] items-center justify-center gap-2.5 rounded-[13px] bg-accent px-6 text-[15px] font-semibold text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.28),0_8px_20px_-8px_color-mix(in_srgb,var(--accent)_70%,transparent)] transition-[filter] hover:brightness-110 max-[700px]:h-12 max-[700px]:px-3"
              >
                <Play className="size-4" />
                Watch trailer
              </a>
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

        <aside className="st-side space-y-[18px] max-[1179px]:grid max-[1179px]:gap-[18px] max-[1179px]:space-y-0 max-[1179px]:min-[701px]:grid-cols-2 max-[1179px]:min-[701px]:items-start">
          <div className="space-y-[18px] max-[1179px]:contents">
            <div className="max-[1179px]:min-[701px]:col-span-2">
              <WhereToWatch where={movie.where} homeDate={movie.homeReleaseDate} />
            </div>
            <ReleaseTimeline theatrical={movie.usTheatricalDate} home={movie.homeReleaseDate} />
            <MoreRatings movie={movie} />
            <LinksCard movie={movie} homepage={extras?.homepage ?? null} />
          </div>
          <p className="px-1 text-xs text-fg-3">
            At home {fmtDate(movie.homeReleaseDate)} · In theaters {fmtDate(movie.usTheatricalDate)}
          </p>
        </aside>
      </div>

      {similar.length > 0 && (
        <section className="mt-12" aria-labelledby="more-like-this">
          <div className="wrap">
            <SectionTitle note="Available to watch now">
              <span id="more-like-this">More like this</span>
            </SectionTitle>
          </div>
          <ul className="bleed-x no-scrollbar -mt-1 flex gap-3 overflow-x-auto pb-4 pt-1 min-[701px]:gap-4">
            {similar.map((m) => (
              <li key={m.tmdbId} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">
                <MovieCard movie={m} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
