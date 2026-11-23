import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { audienceIsBucketed, fmtCount, fmtDate, fmtRuntime, Poster, ServiceChip } from "@/components/movie-card";
import { ImdbIcon, PopcornIcon, TomatoIcon } from "@/components/score-icons";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { parseFilters } from "@/lib/movie-filters";
import { getMovieDetail, type MovieDetail, type ScoreView, type WhereGroup } from "@/lib/movies-query";
import { parsePrefs, PREFS_COOKIE } from "@/lib/prefs";
import { getMovieExtras, type MovieExtras } from "@/lib/tmdb-extras";

const IMG = "https://image.tmdb.org/t/p";

export const metadata: Metadata = { title: "Matinee" };

export default function MoviePage({ params }: PageProps<"/movie/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<DetailSkeleton />}>
          <Detail params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id: raw } = await params;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) notFound();

  // Same review-count thresholds as the list (saved prefs), so faded scores match.
  const prefs = parsePrefs((await cookies()).get(PREFS_COOKIE)?.value);
  const f = parseFilters(prefs);
  const [movie, extras] = await Promise.all([getMovieDetail(db, id, f), getMovieExtras(id).catch(() => null)]);
  if (!movie) notFound();

  return <DetailView movie={movie} extras={extras} />;
}

function DetailView({ movie, extras }: { movie: MovieDetail; extras: MovieExtras | null }) {
  const runtime = fmtRuntime(movie.runtime);
  const year = (movie.usTheatricalDate ?? movie.homeReleaseDate)?.slice(0, 4);
  const facts = [year, extras?.certification, runtime].filter(Boolean);

  return (
    <article>
      {/* Hero: blurred backdrop, poster, title, facts */}
      <div className="relative overflow-hidden border-b border-line">
        {movie.backdropPath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`${IMG}/w1280${movie.backdropPath}`}
            alt=""
            className="absolute inset-0 size-full object-cover opacity-30"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/80 to-ink/40" />
        <div className="relative mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:flex-row sm:px-6 sm:py-12">
          <div className="w-40 shrink-0 overflow-hidden rounded-lg border border-line shadow-2xl sm:w-60">
            <div className="aspect-[2/3]">
              <Poster movie={movie} />
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Link href="/" className="font-mono text-[10px] uppercase tracking-[0.2em] text-dim hover:text-amber">
              ← All movies
            </Link>
            <div>
              <h1 className="font-display text-3xl leading-tight sm:text-5xl">{movie.title}</h1>
              {extras?.originalTitle && <p className="mt-1 text-sm text-dim">{extras.originalTitle}</p>}
              {extras?.tagline && <p className="mt-2 font-display text-lg italic text-cream/70">{extras.tagline}</p>}
            </div>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-dim">
              {facts.map((x, i) => (
                <span key={i} className={i === 1 && extras?.certification ? "rounded border border-line px-1.5 text-xs text-cream" : ""}>
                  {x}
                </span>
              ))}
              {movie.genres.length > 0 && <span>{movie.genres.join(" · ")}</span>}
            </p>

            <BigScores movie={movie} />

            {extras?.trailerKey && (
              <a
                href={`https://www.youtube.com/watch?v=${extras.trailerKey}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-fit items-center gap-2 rounded-md border border-amber/60 px-3 py-1.5 text-sm text-amber hover:bg-amber hover:text-ink"
              >
                ▶ Watch trailer
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-10">
          {movie.overview && (
            <section>
              <SectionTitle>Overview</SectionTitle>
              <p className="max-w-prose leading-relaxed text-cream/85">{movie.overview}</p>
            </section>
          )}

          <section>
            <SectionTitle>Where to watch</SectionTitle>
            {movie.where.length === 0 ? (
              <p className="text-sm text-dim">Not available on any US service right now.</p>
            ) : (
              <WhereToWatch where={movie.where} />
            )}
          </section>

          {extras && extras.cast.length > 0 && (
            <section>
              <SectionTitle>Cast</SectionTitle>
              <ul className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6">
                {extras.cast.map((c) => (
                  <li key={c.id} className="text-center">
                    <div className="mx-auto aspect-square w-full max-w-24 overflow-hidden rounded-full border border-line bg-raised">
                      {c.profilePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`${IMG}/w185${c.profilePath}`} alt={c.name} loading="lazy" className="size-full object-cover" />
                      ) : (
                        <span className="grid size-full place-items-center font-display text-2xl text-dim">{c.name[0]}</span>
                      )}
                    </div>
                    <p className="mt-2 text-xs leading-tight text-cream">{c.name}</p>
                    {c.character && <p className="mt-0.5 text-[11px] leading-tight text-dim">{c.character}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-8">
          <section>
            <SectionTitle>Details</SectionTitle>
            <dl className="space-y-2.5 text-sm">
              <Fact label="In theaters (US)" value={fmtDate(movie.usTheatricalDate)} />
              <Fact label="At home" value={fmtDate(movie.homeReleaseDate)} />
              {extras?.directors.length ? <Fact label={extras.directors.length > 1 ? "Directors" : "Director"} value={extras.directors.join(", ")} /> : null}
              {extras?.writers.length ? <Fact label="Writers" value={extras.writers.join(", ")} /> : null}
              {extras?.studios.length ? <Fact label="Studio" value={extras.studios.join(", ")} /> : null}
              {extras?.originalLanguage && extras.originalLanguage !== "en" && (
                <Fact label="Language" value={langName(extras.originalLanguage)} />
              )}
              {extras?.budget ? <Fact label="Budget" value={usd(extras.budget)} /> : null}
              {extras?.revenue ? <Fact label="Box office" value={usd(extras.revenue)} /> : null}
            </dl>
          </section>

          <section>
            <SectionTitle>More ratings</SectionTitle>
            <dl className="space-y-2.5 text-sm">
              <Fact label="Metacritic" value={movie.metacritic.value !== null ? `${movie.metacritic.value}/100${countText(movie.metacritic.count, "critic")}` : "—"} />
              <Fact label="Letterboxd" value={movie.letterboxd.value !== null ? `${movie.letterboxd.value.toFixed(1)}/5${countText(movie.letterboxd.count, "rating")}` : "—"} />
              <Fact label="TMDB" value={movie.tmdb.value !== null ? `${movie.tmdb.value}%${countText(movie.tmdb.count, "vote")}` : "—"} />
            </dl>
          </section>

          <section>
            <SectionTitle>Links</SectionTitle>
            <ul className="flex flex-wrap gap-2 text-sm">
              {movie.rtUrl && <ExtLink href={`https://www.rottentomatoes.com${movie.rtUrl}`}>Rotten Tomatoes</ExtLink>}
              {movie.imdbId && <ExtLink href={`https://www.imdb.com/title/${movie.imdbId}/`}>IMDb</ExtLink>}
              {movie.imdbId && <ExtLink href={`https://letterboxd.com/imdb/${movie.imdbId}/`}>Letterboxd</ExtLink>}
              <ExtLink href={`https://www.themoviedb.org/movie/${movie.tmdbId}/watch?locale=US`}>JustWatch / TMDB</ExtLink>
              {extras?.homepage && <ExtLink href={extras.homepage}>Official site</ExtLink>}
            </ul>
          </section>
        </aside>
      </div>
    </article>
  );
}

function countText(n: number | null, noun: string) {
  return n === null ? "" : ` · ${fmtCount(n, noun)}`;
}

function BigScore({
  icon,
  value,
  name,
  score,
  noun,
  bucketed = false,
}: {
  icon: React.ReactNode;
  value: string;
  name: string;
  score: ScoreView;
  noun: string;
  bucketed?: boolean;
}) {
  return (
    <div className={`flex items-center gap-2.5 ${score.faded ? "opacity-55" : ""}`} title={score.faded ? "Too few to count in filters & sorting" : undefined}>
      {icon}
      <div>
        <div className="font-display text-2xl leading-none text-cream">{value}</div>
        <div className="mt-1 text-[11px] leading-tight text-dim">
          {name}
          {score.count !== null && (
            <>
              <br />
              {fmtCount(score.count, noun, bucketed)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function BigScores({ movie }: { movie: MovieDetail }) {
  const { tomatometer: t, popcornmeter: p, imdb: i } = movie;
  if (t.value === null && p.value === null && i.value === null) return <p className="text-sm text-dim">No ratings yet.</p>;
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-4">
      {t.value !== null && (
        <BigScore icon={<TomatoIcon fresh={t.value >= 60} className="size-9" />} value={`${t.value}%`} name="Tomatometer" score={t} noun="review" />
      )}
      {p.value !== null && (
        <BigScore icon={<PopcornIcon full={p.value >= 60} className="size-9" />} value={`${p.value}%`} name="Popcornmeter" score={p} noun="rating" bucketed={audienceIsBucketed(p.count)} />
      )}
      {i.value !== null && (
        <BigScore icon={<ImdbIcon className="h-7" />} value={i.value.toFixed(1)} name="IMDb" score={i} noun="vote" />
      )}
    </div>
  );
}

const GROUP_LABEL: Record<WhereGroup["type"], string> = {
  stream: "Stream",
  free: "Free",
  rent: "Rent",
  buy: "Buy",
};

function WhereToWatch({ where }: { where: WhereGroup[] }) {
  return (
    <div className="space-y-4">
      {where.map((g) => (
        <div key={g.type} className="flex items-start gap-4">
          <span className="w-14 shrink-0 pt-2 font-mono text-[10px] uppercase tracking-[0.2em] text-dim">{GROUP_LABEL[g.type]}</span>
          <ul className="flex flex-wrap gap-2">
            {g.services.map((s) => (
              <li key={s.key}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Watch on ${s.name}`}
                  title={s.direct ? `Open ${s.name}` : `See where to watch on TMDB (no direct ${s.name} link yet)`}
                  className="group/tile flex items-center gap-2 rounded-lg border border-line bg-surface py-1.5 pl-1.5 pr-3 text-sm hover:border-amber hover:text-amber"
                >
                  <ServiceChip name={s.name} logoPath={s.logoPath} />
                  {s.name}
                  <span aria-hidden className="text-xs text-dim group-hover/tile:text-amber">
                    ↗
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 font-mono text-[10px] uppercase tracking-[0.25em] text-dim">{children}</h2>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-dashed border-line pb-2">
      <dt className="text-dim">{label}</dt>
      <dd className="text-right text-cream">{value}</dd>
    </div>
  );
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block rounded-md border border-line px-2.5 py-1 text-cream/90 hover:border-amber hover:text-amber"
      >
        {children} ↗
      </a>
    </li>
  );
}

const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(n);

function langName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function DetailSkeleton() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-12 sm:flex-row sm:px-6">
      <div className="skeleton aspect-[2/3] w-40 rounded-lg sm:w-60" />
      <div className="flex-1 space-y-4">
        <div className="skeleton h-10 w-2/3 rounded" />
        <div className="skeleton h-4 w-1/3 rounded" />
        <div className="skeleton h-14 w-1/2 rounded" />
      </div>
    </div>
  );
}
