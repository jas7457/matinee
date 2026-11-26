import Link from "next/link";
import { factSpans, factSpans2, metaItems } from "@/lib/detail-layout";
import { langName } from "@/lib/format";
import { buildMovieTheme } from "@/lib/movie-theme";
import { PosterBox } from "@/components/movie-detail/poster-box";
import { ScoreRow } from "@/components/movie-detail/score-row";
import { User } from "./icons";
import { PosterCard } from "./poster-card";
import { ShowActions, ShowRating } from "./show-actions";
import { airLine, Fact, HeroStatus, offersOf, PeopleLinks, SectionTitle, SideRest, WhereToWatch } from "./show-parts";
import { fmtShortDate, SHOW_SCORES, statusLabel, yearsRunning, type BrowseItem, type Show } from "../_data";

const IMG = "https://image.tmdb.org/t/p";
const SPAN6 = { 2: "min-[701px]:col-span-2", 3: "min-[701px]:col-span-3", 6: "min-[701px]:col-span-6" } as const;
const SPAN2 = { 1: "col-span-1", 2: "col-span-2" } as const;

export const showThemeOf = (s: Pick<Show, "palette">) => buildMovieTheme(s.palette ?? null);

const monthYear = (d: string) => `${fmtShortDate(d).split(" ")[0]} ${d.slice(0, 4)}`;

/** "More like this": TMDB's recommendations as poster cards (scores are mock values derived from TMDB's rating here). */
function similarItems(show: Show): BrowseItem[] {
  return show.recommendations.slice(0, 8).map((r) => {
    const t = Math.round(r.voteAverage * 10 + 4);
    return {
      id: r.id,
      title: r.name,
      posterPath: r.posterPath,
      chip: r.firstAirDate ? r.firstAirDate.slice(0, 4) : "TV",
      sub: "TV series",
      scores: {
        tomatometer: { value: Math.min(98, t), count: 60 + (r.id % 200), faded: false },
        popcornmeter: { value: Math.min(96, t - 8), count: 5000, faded: false },
        imdb: { value: Math.round(r.voteAverage * 10) / 10, count: 40000 + (r.id % 90) * 1000, faded: false },
      },
      logos: [],
    };
  });
}

/**
 * The TV show page: the movie page's layout and parts (hero artwork, tilted poster box, per-poster theme, score block,
 * Where to watch, overview, facts, cast, More like this), with TV's data: years running, status, seasons, network, creators, latest season.
 */
export function ShowDetailView({ show }: { show: Show }) {
  const theme = showThemeOf(show);
  const scores = SHOW_SCORES[show.id];
  const offers = offersOf(show.where);
  const status = statusLabel(show.status, show.inProduction);
  const ended = show.status === "Ended" || show.status === "Canceled";
  const air = airLine(show);
  const years = yearsRunning(show.firstAirDate, show.lastAirDate, ended);
  const runtime = show.episodeRunTime[0] ? `~${show.episodeRunTime[0]}m` : null;
  const metaBits = metaItems({ year: years, runtime: `${show.seasons} ${show.seasons === 1 ? "season" : "seasons"}`, genres: show.genres });
  // The runtime sits after the seasons: "2022–2026 · 5 seasons · ~62m · Drama, Comedy".
  if (runtime) metaBits.splice(2, 0, runtime);
  const long = show.name.length > 28 ? "text-[clamp(28px,3.4vw,50px)]" : show.name.length > 18 ? "text-[clamp(34px,4.4vw,62px)]" : "text-[clamp(36px,5.4vw,76px)]";
  const creators = show.createdBy;
  const seasonsLine = show.seasonList.map((s) => `S${s.n} ${s.airDate ? monthYear(s.airDate) : "TBA"}`).join(" · ");
  const facts = [
    creators.length ? { key: "cre", label: creators.length > 1 ? "Creators" : "Creator", value: <PeopleLinks people={creators} /> } : null,
    show.networks.length ? { key: "net", label: show.networks.length > 1 ? "Networks" : "Network", value: show.networks.map((n) => n.name).join(", ") } : null,
    { key: "sta", label: "Status", value: status, sub: air.detail ?? undefined },
    show.episodeRunTime[0] ? { key: "run", label: "Episode length", value: `${show.episodeRunTime[0]} min`, sub: "Typical" } : null,
    show.originalLanguage ? { key: "lang", label: "Original language", value: langName(show.originalLanguage), sub: show.name !== show.originalName ? show.originalName : undefined } : null,
  ].filter((f): f is NonNullable<typeof f> => !!f);
  const spans6 = factSpans(facts.length);
  const spans2 = factSpans2(facts.length);
  const similar = similarItems(show);

  return (
    <article style={{ ...theme.vars, "--tone": theme.solid.dominant } as React.CSSProperties} className="relative isolate overflow-clip">
      {/* Page-wide wash: the poster, blurred to a mood and darkened, dissolving into the page color as you scroll down. */}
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
                    <span title="TV Parental Guidelines rating" className="inline-block rounded-[4px] border border-fg-3 px-1.5 py-1 align-[1px] text-xs font-semibold leading-none text-fg-2">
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
            <HeroStatus offers={offers} live={air.live} />
            {/* Where the show is in its run: the TV counterpart of the movie page's "Part 2 of the X series" line. */}
            {air.hero && <p className="mt-2 text-[15px] font-medium leading-snug text-fg-2 [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">{air.hero}</p>}
          </div>

          <div className="st-actions">
            {scores ? <ScoreRow movie={scores} /> : <p className="text-sm text-fg-2">No scores yet</p>}
            <ShowActions trailerKey={show.trailerKey} title={show.name} imdbId={show.imdbId} />
          </div>

          <div className="st-where min-[1180px]:hidden">
            <WhereToWatch offers={offers} credit />
          </div>

          <div className="st-main space-y-10">
            <ShowRating />

            {show.overview && (
              <section>
                <SectionTitle>Overview</SectionTitle>
                <p className="max-w-[70ch] text-pretty text-[17px] leading-[1.62] text-fg/90 min-[701px]:text-[19px]">{show.overview}</p>
              </section>
            )}

            <section aria-label="Facts">
              <dl className="grid grid-cols-2 gap-x-6 min-[701px]:grid-cols-6 min-[701px]:gap-x-8">
                {/* Seasons: one compact line, no season pages. */}
                <Fact label="Seasons" className="col-span-2 min-[701px]:col-span-6" sub={seasonsLine}>
                  {show.seasons} {show.seasons === 1 ? "season" : "seasons"} · {show.episodes} episodes
                </Fact>
                {facts.map((f, i) => (
                  <Fact key={f.key} label={f.label} sub={f.sub} className={`${SPAN2[spans2[i] as 1 | 2]} ${SPAN6[spans6[i] as 2 | 3 | 6]}`}>
                    {f.value}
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
                          {c.character && <span className="mt-0.5 line-clamp-1 text-xs leading-tight text-fg-3 min-[701px]:mt-[3px] min-[701px]:line-clamp-2 min-[701px]:text-[13px] min-[701px]:leading-snug">{c.character}</span>}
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
              <WhereToWatch offers={offers} />
            </div>
            <SideRest show={show} metacritic={scores?.metacritic} />
          </div>
        </aside>
      </div>

      {similar.length > 0 && (
        <section className="mt-12" aria-labelledby="more-like-this">
          <div className="wrap">
            <SectionTitle note="Shows like this">
              <span id="more-like-this">More like this</span>
            </SectionTitle>
          </div>
          <ul className="rail-scroll no-scrollbar -mt-1 flex overflow-x-auto pb-4 pt-1 min-[701px]:[--rail-gap:16px]">
            <li aria-hidden className="rail-gutter" />
            {similar.map((m) => (
              <li key={m.id} className="w-[44vw] shrink-0 min-[701px]:w-[176px] min-[1180px]:w-[200px]">
                <PosterCard item={m} />
              </li>
            ))}
            <li aria-hidden className="rail-gutter" />
          </ul>
        </section>
      )}
    </article>
  );
}

