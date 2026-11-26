import Link from "next/link";
import { factSpans, factSpans2 } from "@/lib/detail-layout";
import { fmtCount, langName } from "@/lib/format";
import { buildMovieTheme } from "@/lib/movie-theme";
import { Bookmark, ChevronDown, ChevronRight, ListPlus, Play, StarOutline, User } from "@/components/icons";
import { SectionTitle } from "@/components/movie-detail/movie-detail";
import { PosterBox } from "@/components/movie-detail/poster-box";
import { ScoreRow } from "@/components/movie-detail/score-row";
import { Section, WhereToWatch } from "@/components/movie-detail/cards";
import { TrailerButton } from "@/components/trailer-modal";
import { SiteFooter } from "@/components/site-footer";
import { FIXTURES, fmtDate, seasonsLine, statusLine, uniqueBrands, upcomingSeason, whereOf, yearsRunning } from "../_data/shows";
import { PosterCard } from "./browse";
import { LabHeader } from "./nav";

const IMG = "https://image.tmdb.org/t/p";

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

function PeopleLinks({ people }: { people: { id: number; name: string }[] }) {
  return people.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ", "}
      <Link href={`/person/${p.id}`} className="underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-white hover:decoration-accent">
        {p.name}
      </Link>
    </span>
  ));
}

/** Movie page buttons without the account plumbing (the mock has no shelves): same look. */
function StaticShelfButtons() {
  const base = "inline-flex h-11 items-center gap-2 border border-line-3 bg-white/[0.08] text-[15px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.14]";
  return (
    <>
      <span className="inline-flex">
        <button type="button" className={`${base} rounded-l-full border-r-0 pl-4 pr-3.5`}>
          <Bookmark className="size-4" />
          Want to watch
        </button>
        <button type="button" aria-label="Choose a shelf" className={`${base} rounded-r-full px-2.5`}>
          <ChevronDown className="size-3.5 opacity-70" />
        </button>
      </span>
      <button type="button" className={`${base} rounded-full px-4`}>
        <ListPlus className="size-4" />
        Add to list
      </button>
    </>
  );
}

/** "Your rating": the movie page's rating row, non-interactive here. */
function YourRating() {
  return (
    <section>
      <SectionTitle>Your rating</SectionTitle>
      <div className="flex items-center gap-1 text-fg-3">
        {Array.from({ length: 5 }, (_, i) => (
          <StarOutline key={i} className="size-6" />
        ))}
        <span className="ml-3 text-sm text-fg-3">Rate this show</span>
      </div>
    </section>
  );
}

/** Air dates (the movie page's "Release"), Metacritic / TMDB, and links out. */
function ShowSide({ id }: { id: number }) {
  const { show, scores } = FIXTURES[id];
  const up = upcomingSeason(show);
  const latest = show.seasons.filter((x) => x.airDate && x.episodes > 0).at(-1);
  const cells: { label: string; date: string }[] = [{ label: "Premiered", date: show.firstAirDate }];
  if (latest && latest.n > 1) cells.push({ label: `Season ${latest.n}`, date: latest.airDate! });
  if (up?.date) cells.push({ label: `Season ${up.n}`, date: up.date });
  const ratings: { name: string; value: React.ReactNode; dot?: string; title: string }[] = [];
  if (scores.metacritic !== null) ratings.push({ name: "Metacritic", value: scores.metacritic, dot: scores.metacritic >= 61 ? "#5fc23a" : scores.metacritic >= 40 ? "#f2b705" : "#e5392f", title: "Metascore" });
  if (scores.tmdb) ratings.push({ name: "TMDB", value: <>{scores.tmdb.value}<small className="text-[13px] font-normal text-fg-3">%</small></>, title: `User score · ${fmtCount(scores.tmdb.count, "vote")}` });
  const links = [
    { href: `https://www.rottentomatoes.com/search?search=${encodeURIComponent(show.name)}`, label: "Rotten Tomatoes" },
    show.imdbId && { href: `https://www.imdb.com/title/${show.imdbId}/`, label: "IMDb" },
    { href: `https://www.themoviedb.org/tv/${show.id}/watch?locale=US`, label: "TMDB" },
    show.homepage && { href: show.homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);
  return (
    <>
      <Section title="Air dates">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {cells.map((c) => (
            <div key={c.label} className="leading-snug">
              <small className="block text-xs text-fg-3">{c.label}</small>
              <b className="num text-[15px] font-medium">{fmtDate(c.date)}</b>
            </div>
          ))}
        </div>
        {up && !up.date && <p className="mt-2.5 text-[13px] text-fg-3">Season {up.n} is in production. No premiere date yet.</p>}
      </Section>
      {ratings.length > 0 && (
        <Section title="Ratings">
          <ul className="grid gap-3" style={{ gridTemplateColumns: `repeat(${ratings.length}, minmax(0, auto))`, justifyContent: "space-between" }}>
            {ratings.map((r) => (
              <li key={r.name} title={r.title} className="min-w-0">
                <b className="num block whitespace-nowrap text-xl font-semibold leading-none tracking-[-0.02em]">{r.value}</b>
                <span className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-3">
                  {r.dot && <i aria-hidden className="size-1.5 rounded-full" style={{ background: r.dot }} />}
                  {r.name}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Links">
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-fg-2">
          {links.map((l) => (
            <li key={l.label}>
              <a href={l.href} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-fg">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </Section>
      <p className="mt-8 border-t border-line pt-6 text-xs text-fg-3 max-[1179px]:hidden">
        Streaming data provided by{" "}
        <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className="text-fg-2 transition-colors hover:text-fg">
          JustWatch
        </a>
      </p>
    </>
  );
}

export function ShowDetailView({ id }: { id: number }) {
  const f = FIXTURES[id];
  const { show, scores, runtime } = f;
  const where = whereOf(f);
  const status = statusLine(show);
  const years = yearsRunning(show);
  const theme = buildMovieTheme(show.palette);
  const t = theme.solid.dominant;
  const streamingOn = uniqueBrands(show.providers.flatrate).map((s) => s.name);
  const lang = show.originalLanguage;
  const facts = [
    show.createdBy.length ? { key: "cre", label: show.createdBy.length > 1 ? "Creators" : "Creator", value: <PeopleLinks people={show.createdBy} /> } : null,
    show.networks.length ? { key: "net", label: show.networks.length > 1 ? "Networks" : "Network", value: show.networks.map((n) => n.name).join(", ") } : null,
    { key: "typ", label: "Type", value: show.type === "Scripted" ? "Scripted series" : show.type },
    { key: "run", label: "Episode length", value: `~${runtime} min` },
    lang ? { key: "lang", label: "Original language", value: langName(lang), sub: show.originalName !== show.name ? show.originalName : undefined } : null,
    show.productionCompanies.length ? { key: "stu", label: "Studio", value: show.productionCompanies.slice(0, 2).join(", ") } : null,
  ].filter((x): x is NonNullable<typeof x> => !!x);
  const spans6 = factSpans(facts.length);
  const spans2 = factSpans2(facts.length);
  const long = show.name.length > 28 ? "text-[clamp(28px,3.4vw,50px)]" : show.name.length > 18 ? "text-[clamp(34px,4.4vw,62px)]" : "text-[clamp(36px,5.4vw,76px)]";
  const meta = [years, seasonsLine(show), show.genres.join(", ")];
  const similar = show.recommendations.slice(0, 8);

  return (
    <>
      <div className="relative flex-1">
        <LabHeader mode="tv" active={null} overlay accent={theme.vars["--accent"]} />
        <main>
          <article style={{ ...theme.vars, "--tone": t } as React.CSSProperties} className="relative isolate overflow-clip">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[min(1700px,100%)] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,rgb(0_0_0/0.6)_42%,transparent_100%)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${IMG}/w342${show.posterPath}`} alt="" className="absolute inset-0 size-full scale-[1.6] object-cover opacity-90 [filter:blur(64px)_saturate(1.5)_brightness(0.55)]" />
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
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`${IMG}/w1280${show.backdropPath}`} alt="" className="absolute inset-0 size-full object-cover [object-position:50%_22%]" />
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
                  <PosterBox title={show.name} posterPath={show.posterPath} color={theme.solid.dominant} />
                </div>

                <div className="st-title">
                  <h1 className={`text-balance font-serif font-normal leading-[0.96] tracking-[-0.012em] [text-shadow:0_2px_24px_rgb(0_0_0/0.5)] max-[700px]:text-[34px] ${long}`}>{show.name}</h1>
                  {show.tagline && <p className="mt-2.5 font-serif text-[17px] italic leading-[1.3] text-fg-2 [text-shadow:0_1px_14px_rgb(0_0_0/0.6)] min-[701px]:mt-3">{show.tagline}</p>}
                </div>

                <div className="st-meta">
                  <div className="meta-line text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
                    <ul>
                      {show.contentRating && (
                        <li>
                          <span title="TV parental guideline" className="inline-block rounded-[4px] border border-fg-3 px-1.5 py-1 align-[1px] text-xs font-semibold leading-none text-fg-2">
                            {show.contentRating}
                          </span>
                        </li>
                      )}
                      {meta.map((b, i) => (
                        <li key={b} data-dot={i > 0 ? "" : undefined}>
                          {b}
                        </li>
                      ))}
                    </ul>
                  </div>
                  {/* Two lines: where it streams (as on a movie), then where the series stands. */}
                  <p className="mt-2.5 flex items-center gap-2 text-[15px] font-medium text-fg [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
                    <i aria-hidden className={`size-2 shrink-0 rounded-full ${streamingOn.length ? "bg-accent" : "bg-fg-3"}`} />
                    <span>{streamingOn.length ? `Streaming on ${streamingOn.slice(0, 3).join(", ")}` : "Not streaming in the US"}</span>
                  </p>
                  <p className="mt-1 pl-4 text-[15px] leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
                    {status.label}
                    {status.detail && (
                      <>
                        <span aria-hidden className="mx-2 text-fg-3">
                          ·
                        </span>
                        {status.detail}
                      </>
                    )}
                  </p>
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
                    <StaticShelfButtons />
                    {show.imdbId && (
                      <a href={`https://www.imdb.com/title/${show.imdbId}/`} target="_blank" rel="noopener noreferrer" className="btn btn-text">
                        IMDb
                        <ChevronRight className="-ml-1 size-4" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="st-where min-[1180px]:hidden">
                  <WhereToWatch where={where} homeDate={null} credit />
                </div>

                <div className="st-main space-y-10">
                  <YourRating />

                  <section>
                    <SectionTitle>Overview</SectionTitle>
                    <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{show.overview}</p>
                  </section>

                  <section aria-label="Facts">
                    <dl className="grid grid-cols-2 gap-x-6 min-[701px]:grid-cols-6 min-[701px]:gap-x-8">
                      {facts.map((x, i) => (
                        <Fact key={x.key} label={x.label} sub={x.sub} className={`${SPAN2[spans2[i] as 1 | 2]} ${SPAN6[spans6[i] as 2 | 3 | 6]}`}>
                          {x.value}
                        </Fact>
                      ))}
                    </dl>
                  </section>

                  {show.cast.length > 0 && (
                    <section>
                      <SectionTitle note="Series regulars">Cast</SectionTitle>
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
                                {c.character && (
                                  <span className="mt-0.5 line-clamp-1 text-xs leading-tight text-fg-3 min-[701px]:mt-[3px] min-[701px]:line-clamp-2 min-[701px]:text-[13px] min-[701px]:leading-snug">
                                    {c.character}
                                    <span className="max-[700px]:hidden"> · {c.episodes} eps</span>
                                  </span>
                                )}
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
                    <WhereToWatch where={where} homeDate={null} />
                  </div>
                  <ShowSide id={id} />
                </div>
              </aside>
            </div>

            {similar.length > 0 && (
              <section className="mt-12" aria-labelledby="more-like-this">
                <div className="wrap">
                  <SectionTitle note="Shows to watch next">
                    <span id="more-like-this">More like this</span>
                  </SectionTitle>
                </div>
                <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
                  <li aria-hidden className="rail-gutter" />
                  {similar.map((m) => (
                    <li key={m.id} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">
                      <PosterCard c={{ title: m.name, posterPath: m.posterPath, chip: "", sub: m.year, scores: scores, services: [], href: FIXTURES[m.id] ? `/tv-lab/toggle/show/${m.id}` : null, bare: true }} />
                    </li>
                  ))}
                  <li aria-hidden className="rail-gutter" />
                </ul>
              </section>
            )}
          </article>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
