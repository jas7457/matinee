import type { ReactNode } from "react";
import { daysBetween, fmtCount, fmtDate, releaseTimeline, todayUS } from "@/lib/format";
import type { MovieDetail, WhereGroup } from "@/lib/movies-query";
import { External } from "../icons";
import { ServiceLogo } from "../service-logo";

export function Card({ title, sub, children, className = "" }: { title: string; sub?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`overflow-hidden rounded-[20px] border border-line-2 bg-s1 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_18px_36px_-22px_rgb(0_0_0/0.9)] ${className}`}>
      <h2 className="px-5 pb-1 pt-[18px] font-serif text-[30px] font-normal leading-none text-[var(--heading)]">{title}</h2>
      {sub && <p className="px-5 pb-1 pt-1.5 text-[13.5px] text-fg-3">{sub}</p>}
      {children}
    </section>
  );
}

const GROUPS: Record<WhereGroup["type"], { label: string; sub: string }> = {
  stream: { label: "Stream", sub: "Included with subscription" },
  free: { label: "Free", sub: "Free to watch" },
  rent: { label: "Rent", sub: "Pay per title" },
  buy: { label: "Buy", sub: "Own it" },
};

/** Stream / free / rent / buy groups; every service is a link (direct to the service when we know the page, else TMDB's watch page). */
export function WhereToWatch({ where, homeDate }: { where: WhereGroup[]; homeDate: string | null }) {
  return (
    <Card title="Where to watch" sub={where.length ? "Available now in the United States" : undefined}>
      {where.length === 0 ? (
        <p className="px-5 pb-5 pt-2 text-sm text-fg-3">{homeDate && homeDate > todayUS() ? `Coming to home on ${fmtDate(homeDate)}.` : "Not available on any US service right now."}</p>
      ) : (
        <div className="px-3 pb-2 pt-1.5">
          {where.map((g, i) => (
            <div key={g.type} className={i > 0 ? "mt-1.5 border-t border-line pt-1.5" : ""}>
              <h3 className="flex items-center gap-2 px-2 pb-1.5 pt-2 text-[13px] font-semibold text-fg-2">
                {GROUPS[g.type].label}
                <small className="font-normal text-fg-3">{g.services.length}</small>
              </h3>
              <ul>
                {g.services.map((s) => (
                  <li key={s.key}>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Watch on ${s.name}`}
                      title={s.direct ? `Open ${s.name}` : `See where to watch on TMDB (no direct ${s.name} link yet)`}
                      className="group/w flex items-center gap-[13px] rounded-[14px] p-2 transition-colors hover:bg-s2"
                    >
                      <ServiceLogo name={s.name} logoPath={s.logoPath} w="w154" className="size-[42px] rounded-[11px] shadow-[0_4px_10px_rgb(0_0_0/0.4)]" />
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-[15px] font-semibold">{s.name}</b>
                        <small className="mt-0.5 block text-[12.5px] text-fg-3">{s.direct ? GROUPS[g.type].sub : `${GROUPS[g.type].sub} · via TMDB`}</small>
                      </span>
                      <External className="size-3.5 text-fg-3 transition-colors group-hover/w:text-accent-hi" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="border-t border-line bg-black/20 px-5 py-3 text-[12.5px] text-fg-3">
        Streaming data provided by{" "}
        <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className="text-fg-2 underline decoration-line-3 underline-offset-[3px] hover:text-fg">
          JustWatch
        </a>
      </p>
    </Card>
  );
}

/** US theatrical date → home release date, with the days between. */
export function ReleaseTimeline({ theatrical, home }: { theatrical: string | null; home: string | null }) {
  const t = releaseTimeline(theatrical, home);
  if (t.kind === "none") return null;
  const today = todayUS();
  const homeAgo = home ? daysBetween(home, today) : 0;
  const homeNote = home ? (homeAgo > 0 ? `At home for ${homeAgo} ${homeAgo === 1 ? "day" : "days"}` : homeAgo === 0 ? "Hit home today" : `Home in ${-homeAgo} ${homeAgo === -1 ? "day" : "days"}`) : null;
  return (
    <Card title="Release">
      <div className="px-5 pb-5 pt-3">
        {t.kind === "both" ? (
          <>
            <div className="relative mx-2 mt-7 h-0.5 rounded-full bg-gradient-to-r from-line-3 to-accent">
              <i className="absolute -left-1.5 -top-[5px] size-3 rounded-full border-2 border-s1 bg-fg" />
              <i className="absolute -right-1.5 -top-[5px] size-3 rounded-full border-2 border-s1 bg-accent" />
              <span className="absolute left-1/2 top-[-11px] -translate-x-1/2 bg-s1 px-2 text-[12.5px] font-semibold text-fg-2">{t.days} days</span>
            </div>
            <div className="mt-3.5 flex justify-between gap-3">
              <div className="leading-snug">
                <b className="block text-[15px] font-semibold">{fmtDate(t.theatrical)}</b>
                <small className="text-[12.5px] text-fg-3">In theaters</small>
              </div>
              <div className="text-right leading-snug">
                <b className="block text-[15px] font-semibold">{fmtDate(t.home)}</b>
                <small className="text-[12.5px] text-fg-3">At home</small>
              </div>
            </div>
            <p className="mt-4 text-[13px] leading-snug text-fg-3">
              In theaters <b className="font-semibold text-fg-2">{t.days} days</b> before it came home.{homeNote ? ` ${homeNote}.` : ""}
            </p>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="leading-snug">
                <b className="block text-[15px] font-semibold">{fmtDate(t.home)}</b>
                <small className="text-[12.5px] text-fg-3">At home</small>
              </div>
              <div className="text-right leading-snug">
                {t.kind === "same-day" ? (
                  <>
                    <b className="block text-[15px] font-semibold">{fmtDate(t.theatrical)}</b>
                    <small className="text-[12.5px] text-fg-3">In theaters</small>
                  </>
                ) : (
                  <>
                    <b className="block text-[15px] font-semibold">Never in theaters</b>
                    <small className="text-[12.5px] text-fg-3">Straight to streaming</small>
                  </>
                )}
              </div>
            </div>
            {homeNote && <p className="mt-4 text-[13px] text-fg-3">{homeNote}.</p>}
          </>
        )}
      </div>
    </Card>
  );
}

function RatingRow({ mark, name, sub, value }: { mark: ReactNode; name: string; sub: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 px-5 py-2.5 [&+&]:border-t [&+&]:border-line">
      {mark}
      <div className="min-w-0">
        <b className="block text-[15px] font-semibold">{name}</b>
        <small className="mt-px block text-[12.5px] text-fg-3">{sub}</small>
      </div>
      <span className="ml-auto font-serif text-[28px] leading-none">{value}</span>
    </div>
  );
}

const dim = "font-sans text-[13px] text-fg-3";

/** Metacritic, Letterboxd and TMDB scores (the ones not in the headline strip). */
export function MoreRatings({ movie }: { movie: Pick<MovieDetail, "metacritic" | "letterboxd" | "tmdb"> }) {
  const { metacritic: mc, letterboxd: lb, tmdb } = movie;
  if (mc.value === null && lb.value === null && tmdb.value === null) return null;
  const mcColor = mc.value === null ? "" : mc.value >= 61 ? "#5fc23a" : mc.value >= 40 ? "#f2b705" : "#e5392f";
  return (
    <Card title="More ratings" className="pb-1.5">
      <div className="h-2" />
      {mc.value !== null && (
        <RatingRow
          mark={<span className="grid size-10 shrink-0 place-items-center rounded-[10px] text-[17px] font-bold tabular-nums" style={{ background: mcColor, color: mc.value >= 40 && mc.value < 61 ? "#1a1200" : "#fff" }}>{mc.value}</span>}
          name="Metacritic"
          sub={mc.count ? `Metascore · ${fmtCount(mc.count, "critic")}` : "Metascore, weighted critics"}
          value={<>{mc.value}<small className={dim}> / 100</small></>}
        />
      )}
      {lb.value !== null && (
        <RatingRow
          mark={
            <span className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-line-2 bg-[#14181c]">
              <svg viewBox="0 0 30 18" width="26" height="16" aria-hidden="true">
                <circle cx="8" cy="9" r="6.5" fill="#ff8000" />
                <circle cx="22" cy="9" r="6.5" fill="#40bcf4" />
                <circle cx="15" cy="9" r="6.5" fill="#00e054" opacity=".9" />
              </svg>
            </span>
          }
          name="Letterboxd"
          sub={lb.count ? `Average member rating · ${fmtCount(lb.count, "rating")}` : "Average member rating"}
          value={<>{lb.value.toFixed(1)}<small className={dim}> / 5</small></>}
        />
      )}
      {tmdb.value !== null && (
        <RatingRow
          mark={<span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-[#0d253f] text-[11px] font-extrabold tracking-tight text-[#01b4e4]">TMDB</span>}
          name="TMDB"
          sub={tmdb.count ? `User score · ${fmtCount(tmdb.count, "vote")}` : "User score"}
          value={<>{tmdb.value}<small className={dim}>%</small></>}
        />
      )}
    </Card>
  );
}

/** Links out. */
export function LinksCard({ movie, homepage }: { movie: Pick<MovieDetail, "rtUrl" | "imdbId" | "tmdbId">; homepage: string | null }) {
  const links = [
    movie.rtUrl && { href: `https://www.rottentomatoes.com${movie.rtUrl}`, label: "Rotten Tomatoes" },
    movie.imdbId && { href: `https://www.imdb.com/title/${movie.imdbId}/`, label: "IMDb" },
    movie.imdbId && { href: `https://letterboxd.com/imdb/${movie.imdbId}/`, label: "Letterboxd" },
    { href: `https://www.themoviedb.org/movie/${movie.tmdbId}/watch?locale=US`, label: "JustWatch / TMDB" },
    homepage && { href: homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);
  return (
    <Card title="Links">
      <ul className="flex flex-wrap gap-2 px-5 pb-5 pt-3.5 text-sm">
        {links.map((l) => (
          <li key={l.label}>
            <a href={l.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-[10px] border border-accent/30 bg-s2 px-3 py-1.5 text-fg transition-colors hover:border-accent hover:text-accent-hi">
              {l.label}
              <External className="size-3 text-fg-3" />
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}
