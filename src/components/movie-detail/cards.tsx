import type { ReactNode } from "react";
import { fmtCount, fmtDate, releaseCells, releaseTimeline, todayUS } from "@/lib/format";
import type { MovieDetail, WhereGroup } from "@/lib/movies-query";
import { theatersLine } from "@/lib/movie-status";
import { mergeOffers } from "@/lib/offers";
import { External } from "../icons";
import { ServiceLogo } from "../service-logo";

/** The sidebar has no panel: sections are separated by space and a hairline, each with a 17px Geist 600 heading. */
export function Section({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className={first ? "" : "mt-8 border-t border-line pt-8"}>
      <h2 className="mb-3.5 text-[17px] font-semibold leading-[1.2] text-[var(--heading)]">{title}</h2>
      {children}
    </section>
  );
}

export const CREDIT = (
  <>
    Streaming data provided by{" "}
    <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className="text-fg-2 transition-colors hover:text-fg">
      JustWatch
    </a>
  </>
);

/**
 * One row per service (rent and buy folded together), the whole row a link: straight to the service when we have its page,
 * else TMDB's watch page. Services picked in "My services" come first with a "Your service" label.
 */
export function WhereToWatch({ where, homeDate, mine = [], first = true, credit = false, theaters = null, emptyNote }: { where: WhereGroup[]; homeDate: string | null; mine?: string[]; first?: boolean; credit?: boolean; theaters?: { inTheaters: boolean; usTheatricalDate: string | null } | null; emptyNote?: string }) {
  const offers = mergeOffers(where, mine);
  const inTheaters = theaters ? theatersLine(theaters) : null;
  return (
    <Section title="Where to watch" first={first}>
      {inTheaters && <p className={`text-sm font-medium text-accent ${offers.length ? "mb-3" : ""}`}>{inTheaters}</p>}
      {offers.length === 0 ? (
        <p className={`text-sm text-fg-3 ${inTheaters ? "mt-1" : ""}`}>{inTheaters ? "Not at home yet." : emptyNote ?? (homeDate && homeDate > todayUS() ? `Coming to home on ${fmtDate(homeDate)}.` : "Not available on any US service right now.")}</p>
      ) : (
        <ul className="-mx-2.5 -my-1">
          {offers.map((s) => (
            <li key={s.key}>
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
                  {mine.includes(s.key) && <small className="mt-0.5 block text-xs font-medium leading-none text-accent">Your service</small>}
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

/** Release, ratings and links (the rest of the sidebar). */
export function SideRest({ movie, homepage, first = false, credit = true }: { movie: Pick<MovieDetail, "homeReleaseDate" | "usTheatricalDate" | "inTheaters" | "isAvailable" | "metacritic" | "letterboxd" | "tmdb" | "rtUrl" | "imdbId" | "tmdbId">; homepage: string | null; first?: boolean; credit?: boolean }) {
  return (
    <>
      {/* In theaters and not at home yet: our "home date" is only a guess (the theatrical date), so don't show it. */}
      <Release theatrical={movie.usTheatricalDate} home={movie.inTheaters && !movie.isAvailable ? null : movie.homeReleaseDate} first={first} />
      <Ratings movie={movie} />
      <LinkList movie={movie} homepage={homepage} />
      {credit && <p className="mt-8 border-t border-line pt-6 text-xs text-fg-3 max-[1179px]:hidden">{CREDIT}</p>}
    </>
  );
}

/** US theatrical date, then home release date: always in that order. */
function Release({ theatrical, home, first }: { theatrical: string | null; home: string | null; first: boolean }) {
  const timeline = releaseCells(releaseTimeline(theatrical, home));
  // Only a theatrical date (still in theaters): show just that.
  const { cells, note } = !home && theatrical ? { cells: [{ label: "In theaters", date: theatrical }], note: null } : timeline;
  if (cells.length === 0) return null;
  return (
    <Section title="Release" first={first}>
      <div className="flex gap-8">
        {cells.map((c) => (
          <div key={c.label} className="leading-snug">
            <small className="block text-xs text-fg-3">{c.label}</small>
            <b className="num text-[15px] font-medium">{fmtDate(c.date)}</b>
          </div>
        ))}
      </div>
      {note && <p className="mt-2.5 text-[13px] text-fg-3">{note}</p>}
    </Section>
  );
}

/** Metacritic, Letterboxd and TMDB: the scores not in the hero. Each value is a single unbreakable run. */
export function Ratings({ movie }: { movie: Pick<MovieDetail, "metacritic" | "tmdb"> & Partial<Pick<MovieDetail, "letterboxd">> }) {
  const { metacritic: mc, letterboxd: lb = { value: null, count: null }, tmdb } = movie;
  const items: { name: string; value: ReactNode; dot?: string; title: string }[] = [];
  if (mc.value !== null) items.push({ name: "Metacritic", value: mc.value, dot: mc.value >= 61 ? "#5fc23a" : mc.value >= 40 ? "#f2b705" : "#e5392f", title: mc.count ? `Metascore · ${fmtCount(mc.count, "critic")}` : "Metascore" });
  if (lb.value !== null)
    items.push({
      name: "Letterboxd",
      value: (
        <>
          {lb.value.toFixed(1)}
          <small className="text-[13px] font-normal text-fg-3"> /5</small>
        </>
      ),
      title: lb.count ? `Average member rating · ${fmtCount(lb.count, "rating")}` : "Average member rating",
    });
  if (tmdb.value !== null)
    items.push({
      name: "TMDB",
      value: (
        <>
          {tmdb.value}
          <small className="text-[13px] font-normal text-fg-3">%</small>
        </>
      ),
      title: tmdb.count ? `User score · ${fmtCount(tmdb.count, "vote")}` : "User score",
    });
  if (!items.length) return null;
  return (
    <Section title="Ratings">
      <ul className="grid gap-3" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, auto))`, justifyContent: "space-between" }}>
        {items.map((r) => (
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
  );
}

/** Links out, as plain text (a small ↗ appears on hover). */
function LinkList({ movie, homepage }: { movie: Pick<MovieDetail, "rtUrl" | "imdbId" | "tmdbId">; homepage: string | null }) {
  const links = [
    movie.rtUrl && { href: `https://www.rottentomatoes.com${movie.rtUrl}`, label: "Rotten Tomatoes" },
    movie.imdbId && { href: `https://www.imdb.com/title/${movie.imdbId}/`, label: "IMDb" },
    movie.imdbId && { href: `https://letterboxd.com/imdb/${movie.imdbId}/`, label: "Letterboxd" },
    { href: `https://www.themoviedb.org/movie/${movie.tmdbId}/watch?locale=US`, label: "TMDB" },
    homepage && { href: homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);
  return <LinkSection links={links} />;
}

/** The Links section: plain text links out (shared with the TV page). */
export function LinkSection({ links }: { links: { href: string; label: string }[] }) {
  return (
    <Section title="Links">
      <ul className="flex flex-wrap gap-x-6 text-[15px] text-fg-2 min-[701px]:gap-x-5 min-[701px]:gap-y-2 min-[701px]:text-sm">
        {links.map((l) => (
          <li key={l.label}>
            <a href={l.href} target="_blank" rel="noopener noreferrer" className="group/l inline-flex h-11 items-center transition-colors hover:text-fg active:text-fg min-[701px]:h-auto">
              {l.label}
              <External className="ml-0 size-3 max-w-0 text-fg-3 opacity-0 transition-all group-hover/l:ml-1 group-hover/l:max-w-3 group-hover/l:opacity-100" />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}
