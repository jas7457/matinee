import Link from "next/link";
import { Bookmark, ChevronDown, ChevronRight, ListPlus, Play, User } from "@/components/icons";
import { SideRest } from "./show-side";
import { WhereToWatch } from "@/components/movie-detail/cards";
import { PosterBox } from "@/components/movie-detail/poster-box";
import { ScoreRow } from "@/components/movie-detail/score-row";
import { TrailerButton } from "@/components/trailer-modal";
import { factSpans, factSpans2, metaItems } from "@/lib/detail-layout";
import { langName } from "@/lib/format";
import { buildMovieTheme } from "@/lib/movie-theme";
import type { WhereGroup } from "@/lib/movies-query";
import { NEUTRAL_PALETTE } from "@/lib/poster-color";
import type { Show } from "../_data/shows";
import { PosterCard } from "./poster-card";
import { plural, seasonLine, STATUS_LABEL, yearsLabel } from "./show-format";

const IMG = "https://image.tmdb.org/t/p";

export const showTheme = (show: Pick<Show, "palette">) => buildMovieTheme(show.palette ?? NEUTRAL_PALETTE);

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

/** Where the show streams (mock: groups of offers by type, in the shape WhereToWatch takes). */
export function whereGroups(show: Show): WhereGroup[] {
  const types = ["stream", "free", "rent", "buy"] as const;
  return types
    .map((type) => ({ type, services: show.where.filter((o) => o.type === type).map(({ key, name, logoPath, url, direct }) => ({ key, name, logoPath, url, direct })) }))
    .filter((g) => g.services.length);
}

/** "Streaming on Hulu, Disney+" (the movie page's status line, same look). */
function HeroStatus({ show }: { show: Show }) {
  const names = show.where.filter((o) => o.type === "stream" || o.type === "free").map((o) => o.name);
  const text = names.length ? `Streaming on ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}` : show.where.length ? `Rent or buy on ${show.where[0].name}` : "Not streaming in the US";
  return (
    <p className="mt-2.5 flex items-center gap-2 text-[15px] font-medium text-fg [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
      <i aria-hidden className={`size-2 shrink-0 rounded-full ${show.where.length ? "bg-accent" : "bg-fg-3"}`} />
      <span>{text}</span>
    </p>
  );
}

/** Same pill buttons as the movie page (static in the lab: no sign-in flow). Only "Watch trailer" is filled. */
const ghost = "inline-flex h-11 items-center gap-2 rounded-full border border-line-3 bg-white/[0.08] px-4 text-[15px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.14]";

/** The show page: the movie page's layout, with TV facts (years running, status, seasons, network, creators, next season). */
export function ShowDetailView({ show }: { show: Show }) {
  const theme = showTheme(show);
  const t = theme.solid.dominant;
  const where = whereGroups(show);
  const line = seasonLine(show);
  const lang = show.originalLanguage;
  const metaBits = metaItems({ year: yearsLabel(show), runtime: plural(show.seasons, "season"), genres: show.genres });

  const facts = [
    show.creators.length ? { key: "cre", label: show.creators.length > 1 ? "Creators" : "Creator", value: <PeopleLinks people={show.creators} /> } : null,
    show.networks.length ? { key: "net", label: show.networks.length > 1 ? "Networks" : "Network", value: show.networks.join(", ") } : null,
    { key: "sta", label: "Status", value: STATUS_LABEL[show.status] },
    { key: "sea", label: "Seasons", value: plural(show.seasons, "season"), sub: plural(show.episodes, "episode") },
    show.runtime ? { key: "run", label: "Episode length", value: `About ${show.runtime} min` } : null,
    lang ? { key: "lang", label: "Original language", value: langName(lang), sub: show.originalName !== show.name ? show.originalName : undefined } : null,
  ].filter((f): f is NonNullable<typeof f> => !!f);
  const spans6 = factSpans(facts.length);
  const spans2 = factSpans2(facts.length);
  const long = show.name.length > 28 ? "text-[clamp(28px,3.4vw,50px)]" : show.name.length > 18 ? "text-[clamp(34px,4.4vw,62px)]" : "text-[clamp(36px,5.4vw,76px)]";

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
                {show.contentRating && (
                  <li>
                    <span title="TV parental guideline" className="inline-block rounded-[4px] border border-fg-3 px-1.5 py-1 align-[1px] text-xs font-semibold leading-none text-fg-2">
                      {show.contentRating}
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
            <HeroStatus show={show} />
            {line && (
              <p className={`mt-1.5 pl-4 text-[15px] [text-shadow:0_1px_12px_rgb(0_0_0/0.6)] ${line.upcoming ? "font-medium text-accent-hi" : "text-fg-2"}`}>{line.text}</p>
            )}
          </div>

          <div className="st-actions">
            <ScoreRow movie={show.scores} />
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
              {show.trailerKey && (
                <TrailerButton videoKey={show.trailerKey} title={show.name} syncUrl className="btn btn-primary">
                  <Play className="size-3.5" />
                  Watch trailer
                </TrailerButton>
              )}
              <span className="inline-flex">
                <button type="button" className="inline-flex h-11 items-center gap-2 rounded-l-full border border-r-0 border-line-3 bg-white/[0.08] pl-4 pr-3.5 text-[15px] font-semibold leading-none text-fg transition-colors hover:bg-white/[0.14]">
                  <Bookmark className="size-4" />
                  Want to watch
                </button>
                <button type="button" aria-label="Choose a shelf" className="inline-flex h-11 items-center rounded-r-full border border-line-3 bg-white/[0.08] px-2.5 text-fg transition-colors hover:bg-white/[0.14]">
                  <ChevronDown className="size-3.5 opacity-70" />
                </button>
              </span>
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
            <WhereToWatch where={where} homeDate={null} credit />
          </div>

          <div className="st-main space-y-10">
            {show.overview && (
              <section>
                <SectionTitle>Overview</SectionTitle>
                <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{show.overview}</p>
              </section>
            )}

            <section aria-label="Facts">
              <dl className="grid grid-cols-2 gap-x-6 min-[701px]:grid-cols-6 min-[701px]:gap-x-8">
                {facts.map((f, i) => (
                  <Fact key={f.key} label={f.label} sub={f.sub} className={`${SPAN2[spans2[i] as 1 | 2]} ${SPAN6[spans6[i] as 2 | 3 | 6]}`}>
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
                          {c.character && (
                            <span className="mt-0.5 line-clamp-1 text-xs leading-tight text-fg-3 min-[701px]:mt-[3px] min-[701px]:line-clamp-2 min-[701px]:text-[13px] min-[701px]:leading-snug">
                              {c.character}
                              <span className="max-[700px]:hidden"> · {plural(c.episodes, "ep")}</span>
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
            <SideRest show={show} />
          </div>
        </aside>
      </div>

      {show.similar.length > 0 && (
        <section className="mt-12" aria-labelledby="more-like-this">
          <div className="wrap">
            <SectionTitle note="TV shows">
              <span id="more-like-this">More like this</span>
            </SectionTitle>
          </div>
          <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
            <li aria-hidden className="rail-gutter" />
            {show.similar.map((m) => (
              <li key={m.id} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">
                <PosterCard title={m.name} posterPath={m.posterPath} chip={m.year} meta={m.genre} scores={m} />
              </li>
            ))}
            <li aria-hidden className="rail-gutter" />
          </ul>
        </section>
      )}
    </article>
  );
}
