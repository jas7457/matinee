import type { ReactNode } from "react";
import { letterboxdUrl } from "@/lib/outbound-links";
import { REFERENCE_COUNTRY, countryShort, todayIn, type CountryCode } from "@/lib/countries";
import { fallbackLabel, fallbackSuffix } from "@/lib/date-fallback";
import { fmtCount, fmtDate, releaseCells, releaseTimeline } from "@/lib/format";
import type { MovieDetail, WhereGroup } from "@/lib/movies-query";
import { theatersLine } from "@/lib/movie-status";
import { mergeOffers } from "@/lib/offers";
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
export function WhereToWatch({ where, homeDate, homeFallback = false, country = REFERENCE_COUNTRY, mine = [], first = true, credit = false, theaters = null, emptyNote }: { where: WhereGroup[]; homeDate: string | null; /** The home date is the reference country's (marked "(US date)"). */ homeFallback?: boolean; country?: CountryCode; mine?: string[]; first?: boolean; credit?: boolean; theaters?: { inTheaters: boolean; usTheatricalDate: string | null } | null; emptyNote?: string }) {
  const offers = mergeOffers(where, mine);
  const inTheaters = theaters ? theatersLine(theaters) : null;
  return (
    <Section title="Where to watch" first={first}>
      {inTheaters && <p className={`text-sm font-medium text-accent ${offers.length ? "mb-3" : ""}`}>{inTheaters}</p>}
      {offers.length === 0 ? (
        <p className={`text-sm text-fg-3 ${inTheaters ? "mt-1" : ""}`}>{inTheaters ? "Not at home yet." : emptyNote ?? (homeDate && homeDate > todayIn(country) ? `Coming to home on ${fmtDate(homeDate)}${homeFallback ? fallbackSuffix() : ""}.` : `Not available on any service in ${countryShort(country)} right now.`)}</p>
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

/** Release and ratings (the rest of the sidebar), then the JustWatch credit. */
export function SideRest({ movie, first = false, credit = true }: { movie: Pick<MovieDetail, "homeDateFallback" | "theatricalElsewhere" | "homeReleaseDate" | "usTheatricalDate" | "inTheaters" | "isAvailable" | "metacritic" | "letterboxd" | "imdbId">; first?: boolean; credit?: boolean }) {
  return (
    <>
      {/* In theaters and not at home yet: our "home date" is only a guess (the theatrical date), so don't show it. */}
      <Release theatrical={movie.usTheatricalDate} home={movie.inTheaters && !movie.isAvailable ? null : movie.homeReleaseDate} homeFallback={movie.homeDateFallback} theatricalElsewhere={movie.theatricalElsewhere} first={first} />
      <Ratings movie={movie} />
      {credit && <p className="mt-8 border-t border-line pt-6 text-xs text-fg-3 max-[1179px]:hidden">{CREDIT}</p>}
    </>
  );
}

/** US theatrical date, then home release date: always in that order. */
function Release({ theatrical, home, homeFallback, theatricalElsewhere, first }: { theatrical: string | null; home: string | null; homeFallback: boolean; theatricalElsewhere?: boolean; first: boolean }) {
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
            {homeFallback && c.label === "At home" && <small className="mt-0.5 block text-xs text-fg-3">{fallbackLabel()}</small>}
          </div>
        ))}
      </div>
      {/* A borrowed home date with no theatrical date of this country's own says nothing about "straight to streaming" or "N days later". */}
      {note && !homeFallback && !(theatricalElsewhere && !theatrical) && <p className="mt-2.5 text-[13px] text-fg-3">{note}</p>}
    </Section>
  );
}

/**
 * Metacritic and Letterboxd: the scores not in the hero (TMDB's score is not shown). Letterboxd links to the title's Letterboxd page
 * (movies only, by IMDb id); Metacritic has no stored URL, so it is plain. Each value is a single unbreakable run.
 */
export function Ratings({ movie }: { movie: Pick<MovieDetail, "metacritic"> & Partial<Pick<MovieDetail, "letterboxd" | "imdbId">> }) {
  const { metacritic: mc, letterboxd: lb = { value: null, count: null }, imdbId } = movie;
  const items: { name: string; value: ReactNode; text: string; dot?: string; countText: string; href?: string }[] = [];
  if (mc.value !== null) items.push({ name: "Metacritic", value: mc.value, text: `${mc.value}`, dot: mc.value >= 61 ? "#5fc23a" : mc.value >= 40 ? "#f2b705" : "#e5392f", countText: fmtCount(mc.count, "critic") });
  if (lb.value !== null)
    items.push({
      name: "Letterboxd",
      value: (
        <>
          {lb.value.toFixed(1)}
          <small className="text-[13px] font-normal text-fg-3"> /5</small>
        </>
      ),
      text: `${lb.value.toFixed(1)} out of 5`,
      countText: fmtCount(lb.count, "rating"),
      href: letterboxdUrl(imdbId) ?? undefined,
    });
  if (!items.length) return null;
  return (
    <Section title="Ratings">
      <ul className="grid gap-3" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, auto))`, justifyContent: "space-between" }}>
        {items.map((r) => {
          const body = (
            <>
              <b className="num block whitespace-nowrap text-xl font-semibold leading-none tracking-[-0.02em]">{r.value}</b>
              <span className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-3">
                {r.dot && <i aria-hidden className="size-1.5 rounded-full" style={{ background: r.dot }} />}
                {r.name}
              </span>
              {r.countText && <span className="sr-only">{r.countText}</span>}
            </>
          );
          return (
            <li key={r.name} className="min-w-0">
              {r.href ? (
                <a
                  href={r.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${r.name}: ${r.text}${r.countText ? `, ${r.countText}` : ""} (opens in a new tab)`}
                  className="-mx-1.5 -my-1 block rounded-lg px-1.5 py-1 outline-none transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-accent-hi"
                >
                  {body}
                </a>
              ) : (
                <div>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
