import Link from "next/link";
import { PosterBox } from "@/components/movie-detail/poster-box";
import { ScoreRow } from "@/components/movie-detail/score-row";
import { ServiceLogo } from "@/components/service-logo";
import { StarOutline } from "@/components/icons";
import { TrailerButton } from "@/components/trailer-modal";
import { factSpans, factSpans2, metaItems } from "@/lib/detail-layout";
import { langName } from "@/lib/format";
import { buildMovieTheme } from "@/lib/movie-theme";
import { Bookmark, ChevronRight, ListPlus, Play, User, External } from "./icons";
import { PosterCard } from "./poster-card";
import { Header } from "./header";
import { BASE } from "./media-dock";
import { allShows, basedOn, dFull, FULL_IDS, nextLine, TODAY, showOffers, showScores, statusLabel, yearsRunning, type Show } from "../_data";

const IMG = "https://image.tmdb.org/t/p";

export const showTheme = (s: Pick<Show, "palette">) => buildMovieTheme(s.palette ?? null);

function SectionTitle({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
      {children}
      {note && <small className="text-sm font-normal tracking-normal text-fg-3">{note}</small>}
    </h2>
  );
}

const SPAN6 = { 2: "min-[701px]:col-span-2", 3: "min-[701px]:col-span-3", 6: "min-[701px]:col-span-6" } as const;
const SPAN2 = { 1: "col-span-1", 2: "col-span-2" } as const;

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

/** Sidebar section: space and a hairline, no panel. */
function Section({ title, first = false, children }: { title: string; first?: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={first ? "" : "mt-8 border-t border-line pt-8"}>
      <h2 className="mb-3.5 text-[17px] font-semibold leading-[1.2] text-[var(--heading)]">{title}</h2>
      {children}
    </section>
  );
}

const CREDIT = (
  <>
    Streaming data provided by{" "}
    <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className="text-fg-2 transition-colors hover:text-fg">
      JustWatch
    </a>
  </>
);

function WhereToWatch({ show, credit = false }: { show: Show; credit?: boolean }) {
  const offers = showOffers(show);
  return (
    <Section title="Where to watch" first>
      {offers.length === 0 ? (
        <p className="text-sm text-fg-3">Not available on any US service right now.</p>
      ) : (
        <ul className="-mx-2.5 -my-1">
          {offers.map((s) => (
            <li key={s.name}>
              <a
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Watch on ${s.name}, ${s.label}`}
                title={s.direct ? `Open ${s.name}` : `See where to watch on TMDB (no direct ${s.name} link yet)`}
                className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-white/[0.06]"
              >
                <ServiceLogo name={s.name} logoPath={s.logoPath} w="w154" className="size-8 rounded-lg" />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[15px] font-medium">{s.name}</b>
                </span>
                <span className="shrink-0 text-[13px] text-fg-3">{s.label}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {credit && <p className="mt-4 text-xs text-fg-3">{CREDIT}</p>}
    </Section>
  );
}

/** The movie page's Release cells, for a show: when it premiered and where its seasons stand. */
function AirDates({ show }: { show: Show }) {
  const latest = show.seasonList.filter((x) => x.airDate && x.airDate <= TODAY).at(-1);
  const next = nextLine(show);
  const cells = [
    { label: "Premiered", text: dFull(show.firstAirDate) },
    next.upcoming && show.nextEpisode
      ? { label: show.nextEpisode.episode === 1 ? `Season ${show.nextEpisode.season}` : `Season ${show.nextEpisode.season} continues`, text: dFull(show.nextEpisode.airDate) }
      : latest?.airDate
        ? { label: show.status === "Ended" || show.status === "Canceled" ? "Final season" : "Latest season", text: dFull(latest.airDate) }
        : null,
  ].filter((c): c is { label: string; text: string } => !!c);
  return (
    <Section title="Air dates">
      <div className="flex gap-8">
        {cells.map((c) => (
          <div key={c.label} className="leading-snug">
            <small className="block text-xs text-fg-3">{c.label}</small>
            <b className="num text-[15px] font-medium">{c.text}</b>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Metacritic({ value }: { value: number | null }) {
  if (value === null) return null;
  const dot = value >= 61 ? "#5fc23a" : value >= 40 ? "#f2b705" : "#e5392f";
  return (
    <Section title="Ratings">
      <div title="Metascore">
        <b className="num block whitespace-nowrap text-xl font-semibold leading-none tracking-[-0.02em]">{value}</b>
        <span className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-3">
          <i aria-hidden className="size-1.5 rounded-full" style={{ background: dot }} />
          Metacritic
        </span>
      </div>
    </Section>
  );
}

function Links({ show }: { show: Show }) {
  const links = [
    { href: `https://www.rottentomatoes.com/search?search=${encodeURIComponent(show.name)}`, label: "Rotten Tomatoes" },
    show.imdbId && { href: `https://www.imdb.com/title/${show.imdbId}/`, label: "IMDb" },
    { href: `https://www.themoviedb.org/tv/${show.id}/watch?locale=US`, label: "TMDB" },
    show.homepage && { href: show.homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);
  return (
    <Section title="Links">
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-fg-2">
        {links.map((l) => (
          <li key={l.label}>
            <a href={l.href} target="_blank" rel="noopener noreferrer" className="group/l inline-flex items-center transition-colors hover:text-fg">
              {l.label}
              <External className="ml-0 size-3 max-w-0 text-fg-3 opacity-0 transition-all group-hover/l:ml-1 group-hover/l:max-w-3 group-hover/l:opacity-100" />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const ghost = "inline-flex h-11 items-center gap-2 rounded-full border border-line-3 bg-white/[0.08] px-4 text-[15px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.14]";

export function ShowDetail({ show }: { show: Show }) {
  const theme = showTheme(show);
  const t = theme.solid.dominant;
  const scores = showScores(show.id);
  const next = nextLine(show);
  const names = show.providers.map((p) => p.name);
  const streaming = names.length ? `Streaming on ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}` : "Not streaming in the US";
  const metaBits = metaItems({
    year: yearsRunning(show),
    runtime: `${show.seasons} ${show.seasons === 1 ? "season" : "seasons"}`,
    genres: show.genres,
  });
  const long = show.name.length > 28 ? "text-[clamp(28px,3.4vw,50px)]" : show.name.length > 18 ? "text-[clamp(34px,4.4vw,62px)]" : "text-[clamp(36px,5.4vw,76px)]";
  const based = basedOn(show.id);
  const facts = [
    show.creators.length ? { key: "cre", label: show.creators.length > 1 ? "Creators" : "Creator", value: <People people={show.creators} /> } : based ? { key: "bas", label: "Based on", value: based } : null,
    show.networks.length ? { key: "net", label: show.networks.length > 1 ? "Networks" : "Network", value: show.networks.join(", ") } : null,
    { key: "sta", label: "Status", value: statusLabel(show) },
    { key: "eps", label: "Episodes", value: `${show.episodes} episodes`, sub: show.runtime ? `About ${show.runtime} min each` : undefined },
    { key: "lang", label: "Original language", value: langName(show.language) },
  ].filter((f): f is NonNullable<typeof f> => !!f);
  const spans6 = factSpans(facts.length);
  const spans2 = factSpans2(facts.length);
  const similar = allShows().filter((s) => s.id !== show.id && s.providers.length).slice(0, 8);

  return (
    <article style={{ ...theme.vars, "--tone": t } as React.CSSProperties} className="relative isolate overflow-clip">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[min(1700px,100%)] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,rgb(0_0_0/0.6)_42%,transparent_100%)]">
        {show.posterPath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${IMG}/w342${show.posterPath}`} alt="" className="absolute inset-0 size-full scale-[1.6] object-cover opacity-90 [filter:blur(64px)_saturate(1.5)_brightness(0.55)]" />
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

      <div className="relative z-[1] h-[360px] min-[701px]:h-[512px] min-[1180px]:h-[592px]">
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,#000_0%,#000_52%,transparent_100%)]">
          {show.backdropPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${IMG}/w1280${show.backdropPath}`} alt="" className="absolute inset-0 size-full object-cover [object-position:50%_22%]" />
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
            <PosterBox title={show.name} posterPath={show.posterPath} color={show.palette?.dominant ?? null} />
          </div>

          <div className="st-title">
            <h1 className={`text-balance font-serif font-normal leading-[0.96] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)] max-[700px]:text-[34px] ${long}`}>{show.name}</h1>
            {show.tagline && <p className="mt-2.5 font-serif text-[17px] italic leading-[1.3] text-fg-2 [text-shadow:0_1px_14px_rgb(0_0_0/0.6)] min-[701px]:mt-3">{show.tagline}</p>}
          </div>

          <div className="st-meta">
            <div className="meta-line text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
              <ul>
                {show.certification && (
                  <li>
                    <span title="TV parental rating" className="inline-block rounded-[4px] border border-fg-3 px-1.5 py-1 align-[1px] text-xs font-semibold leading-none text-fg-2">
                      {show.certification}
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
            <p className="mt-2.5 flex items-center gap-2 text-[15px] font-medium text-fg [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
              <i aria-hidden className={`size-2 shrink-0 rounded-full ${names.length ? "bg-accent" : "bg-fg-3"}`} />
              <span>{streaming}</span>
            </p>
            {next.text && <p className={`mt-1 pl-4 text-sm [text-shadow:0_1px_12px_rgb(0_0_0/0.6)] ${next.upcoming ? "font-medium text-accent-hi" : "text-fg-2"}`}>{next.text}</p>}
          </div>

          <div className="st-actions">
            <ScoreRow movie={scores} />
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
              {show.trailerKey && (
                <TrailerButton videoKey={show.trailerKey} title={show.name} className="btn btn-primary">
                  <Play className="size-3.5" />
                  Watch trailer
                </TrailerButton>
              )}
              <button type="button" className={ghost}>
                <Bookmark className="size-4" />
                Want to watch
              </button>
              <button type="button" className={ghost}>
                <ListPlus className="size-4" />
                Add to list
              </button>
              {show.imdbId && (
                <a href={`https://www.imdb.com/title/${show.imdbId}/`} target="_blank" rel="noopener noreferrer" className="btn btn-text">
                  IMDb
                  <ChevronRight className="-ml-1 size-4" />
                </a>
              )}
            </div>
          </div>

          <div className="st-where min-[1180px]:hidden">
            <WhereToWatch show={show} credit />
          </div>

          <div className="st-main space-y-10">
            <section aria-label="Your rating and review" className="max-w-[640px]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <h2 className="text-[15px] font-semibold text-[var(--heading)]">Your rating</h2>
                <span className="flex gap-1" aria-hidden>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <StarOutline key={i} className="size-7" />
                  ))}
                </span>
                <button type="button" className="text-sm font-medium text-fg-2 transition-colors hover:text-fg">
                  Write a review
                </button>
              </div>
            </section>

            {show.overview && (
              <section>
                <SectionTitle>Overview</SectionTitle>
                <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{show.overview}</p>
              </section>
            )}

            <section aria-label="Facts">
              <dl className="grid grid-cols-2 gap-x-6 min-[701px]:grid-cols-6 min-[701px]:gap-x-8">
                {facts.map((f, i) => (
                  <Fact key={f.key} label={f.label} sub={"sub" in f ? f.sub : undefined} className={`${SPAN2[spans2[i] as 1 | 2]} ${SPAN6[spans6[i] as 2 | 3 | 6]}`}>
                    {f.value}
                  </Fact>
                ))}
              </dl>
            </section>

            {show.cast.length > 0 && (
              <section>
                <SectionTitle note={`${show.cast.length} billed`}>Cast</SectionTitle>
                <ul className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 min-[701px]:mx-0 min-[701px]:grid min-[701px]:grid-cols-3 min-[701px]:gap-x-8 min-[701px]:gap-y-6 min-[701px]:overflow-visible min-[701px]:px-0 min-[701px]:pb-0">
                  {show.cast.map((c) => (
                    <li key={c.id} className="w-[76px] min-w-0 shrink-0 min-[701px]:w-auto">
                      <Link href={`/person/${c.id}`} className="group/c flex flex-col text-center outline-none min-[701px]:flex-row min-[701px]:items-center min-[701px]:gap-4 min-[701px]:text-left">
                        <div className="mx-auto grid size-[72px] shrink-0 place-items-center overflow-hidden rounded-full bg-s3 text-fg-3 ring-1 ring-white/10 transition-shadow group-hover/c:ring-white/35 group-focus-visible/c:ring-2 group-focus-visible/c:ring-accent-hi min-[701px]:mx-0 min-[701px]:size-16">
                          {c.profilePath ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={`${IMG}/w185${c.profilePath}`} alt="" loading="lazy" className="size-full object-cover [object-position:center_20%]" />
                          ) : (
                            <User className="size-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <b className="mt-2 line-clamp-2 text-xs font-medium leading-tight transition-colors group-hover/c:text-white min-[701px]:mt-0 min-[701px]:line-clamp-none min-[701px]:text-[15px] min-[701px]:font-semibold">{c.name}</b>
                          {c.character && <span className="mt-0.5 line-clamp-1 text-xs leading-tight text-fg-3 min-[701px]:mt-[3px] min-[701px]:line-clamp-2 min-[701px]:text-[13px] min-[701px]:leading-snug">{c.character}</span>}
                          <span className="num mt-0.5 block text-xs leading-tight text-fg-3 max-[700px]:hidden min-[701px]:text-[13px]">{c.episodes} episodes</span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>

        <aside className="st-side">
          <div className="[@media(min-width:1180px)_and_(min-height:900px)]:sticky [@media(min-width:1180px)_and_(min-height:900px)]:top-6">
            <div className="max-[1179px]:hidden">
              <WhereToWatch show={show} />
            </div>
            <AirDates show={show} />
            <Metacritic value={scores.metacritic} />
            <Links show={show} />
            <p className="mt-8 border-t border-line pt-6 text-xs text-fg-3 max-[1179px]:hidden">{CREDIT}</p>
          </div>
        </aside>
      </div>

      <section className="mt-12" aria-labelledby="more-like-this">
        <div className="wrap">
          <SectionTitle note="Available to watch now">
            <span id="more-like-this">More like this</span>
          </SectionTitle>
        </div>
        <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
          <li aria-hidden className="rail-gutter" />
          {similar.map((m) => {
            const nl = nextLine(m);
            return (
              <li key={m.id} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">
                <PosterCard
                  href={FULL_IDS.includes(m.id) ? `${BASE}/show/${m.id}` : undefined}
                  title={m.name}
                  posterPath={m.posterPath}
                  color={m.palette?.dominant ?? null}
                  chip={yearsRunning(m)}
                  sub={`${m.seasons} ${m.seasons === 1 ? "season" : "seasons"} · ${nl.upcoming ? nl.text.replace("premieres ", "") : (m.genres[0] ?? "")}`}
                  providers={m.providers}
                  scores={showScores(m.id)}
                />
              </li>
            );
          })}
          <li aria-hidden className="rail-gutter" />
        </ul>
      </section>
    </article>
  );
}

function People({ people }: { people: { id: number; name: string }[] }) {
  return people.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ", "}
      <Link href={`/person/${p.id}`} className="underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-white hover:decoration-accent">
        {p.name}
      </Link>
    </span>
  ));
}

/** The page: the header floats over the hero and takes the poster's accent, exactly like a movie page. */
export function ShowPage({ show }: { show: Show }) {
  return (
    <div className="relative flex-1">
      <Header medium="tv" overlay accent={showTheme(show).vars["--accent"]} />
      <main>
        <ShowDetail show={show} />
      </main>
    </div>
  );
}
