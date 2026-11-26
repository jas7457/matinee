import type { ReactNode } from "react";
import Link from "next/link";
import { ServiceLogo } from "@/components/service-logo";
import { External } from "./icons";
import type { Provider, Show } from "../_data";
import { fmtLongDate, fmtShortDate, fmtWeekday, statusLabel, TODAY } from "../_data";

/** Same as the movie page's SectionTitle (copied so this folder doesn't pull in the movie view). */
export function SectionTitle({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 text-[20px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--heading)] min-[701px]:text-[22px]">
      {children}
      {note && <small className="text-sm font-normal tracking-normal text-fg-3">{note}</small>}
    </h2>
  );
}

export function Fact({ label, children, sub, className = "" }: { label: string; children: ReactNode; sub?: string; className?: string }) {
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

export function PeopleLinks({ people }: { people: { id: number; name: string }[] }) {
  return people.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ", "}
      <Link href={`/person/${p.id}`} className="underline decoration-line-3 underline-offset-[3px] transition-colors hover:text-white hover:decoration-accent">
        {p.name}
      </Link>
    </span>
  ));
}

/* ── Where we are in the show's run ─────────────────────────────────────────────────────────────── */

const lastSeasonAir = (s: Show) => [...s.seasonList].reverse().find((x) => x.airDate)?.airDate ?? null;

/**
 * The one-line "where is this show now" under the title, from TMDB's status, next episode and season dates:
 *   "Season 3 premieres Mar 4" · "Season 4 airing · New episode Sun, Nov 29" · "Season 3 in production" · "Latest season Jun 25, 2026".
 */
export function airLine(s: Show): { label: string; detail: string | null; hero: string | null; live: boolean } {
  const ended = s.status === "Ended" || s.status === "Canceled";
  const status = statusLabel(s.status, s.inProduction);
  const latest = lastSeasonAir(s);
  const pending = s.seasonList.find((x) => !x.airDate);
  if (s.nextEpisode) {
    const n = s.nextEpisode;
    const detail = n.episode === 1 ? `Season ${n.season} premieres ${fmtShortDate(n.airDate)}` : `Season ${n.season} airing · New episode ${fmtWeekday(n.airDate)}`;
    return { label: status, detail, hero: detail, live: true };
  }
  const latestText = latest ? `Latest season ${fmtLongDate(latest)}` : null;
  if (ended) return { label: status, detail: latestText, hero: latestText ? `${status} · ${latestText}` : status, live: false };
  const detail = pending ? `Season ${pending.n} in production` : latestText;
  return { label: status, detail, hero: detail, live: false };
}

/** Service names that stream this show, for the hero line ("Streaming on Hulu, Disney+"). */
export function HeroStatus({ offers, live }: { offers: Offer[]; live: boolean }) {
  const subs = offers.filter((o) => o.label === "Subscription");
  const names = (subs.length ? subs : offers).map((o) => o.name);
  const shown = names.slice(0, 3).join(", ");
  const text = !offers.length ? "Not streaming in the US" : subs.length ? `Streaming on ${shown}${names.length > 3 ? ` +${names.length - 3}` : ""}` : `Rent or buy on ${shown}`;
  return (
    <p className="mt-2.5 flex items-center gap-2 text-[15px] font-medium text-fg [text-shadow:0_1px_12px_rgb(0_0_0/0.6)]">
      <i aria-hidden className={`size-2 shrink-0 rounded-full ${offers.length || live ? "bg-accent" : "bg-fg-3"}`} />
      <span>{text}</span>
    </p>
  );
}

/* ── Where to watch ────────────────────────────────────────────────────────────────────────────── */

export type Offer = { key: string; name: string; logo: string | null; url: string; label: string };

const SKIP = /Amazon Channel|Apple TV channel|YouTube TV|fuboTV|Philo|Spectrum|Google Play|with Ads|Fandango|YouTube Free/i;
const RENAME: [RegExp, string, string][] = [
  [/^Amazon (Prime )?Video$/, "Prime Video", "https://www.primevideo.com/"],
  [/^Apple TV( Store)?$/, "Apple TV", "https://tv.apple.com/"],
  [/^Disney Plus$/, "Disney+", "https://www.disneyplus.com/"],
  [/^Paramount Plus/, "Paramount+", "https://www.paramountplus.com/"],
  [/^Hulu$/, "Hulu", "https://www.hulu.com/"],
  [/^Netflix$/, "Netflix", "https://www.netflix.com/"],
  [/^Max$|^HBO Max$/, "HBO Max", "https://www.hbomax.com/"],
];

/** One row per service (direct links stand in for Streaming Availability's, which the mockup doesn't call). */
export function offersOf(where: Provider[]): Offer[] {
  const by = new Map<string, Offer & { stream: boolean }>();
  for (const p of where) {
    if (SKIP.test(p.name)) continue;
    const r = RENAME.find(([re]) => re.test(p.name));
    const name = r?.[1] ?? p.name;
    const stream = p.type === "stream" || p.type === "free";
    const cur = by.get(name);
    if (!cur) by.set(name, { key: name, name, logo: p.logo, url: r?.[2] ?? "https://www.themoviedb.org/", label: "", stream });
    else if (stream) cur.stream = true;
  }
  return [...by.values()]
    .map((o) => ({ ...o, label: o.stream ? "Subscription" : "Buy" }))
    .sort((a, b) => Number(b.label === "Subscription") - Number(a.label === "Subscription"));
}

export function Section({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }) {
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

export function WhereToWatch({ offers, first = true, credit = false }: { offers: Offer[]; first?: boolean; credit?: boolean }) {
  return (
    <Section title="Where to watch" first={first}>
      {offers.length === 0 ? (
        <p className="text-sm text-fg-3">Not available on any US service right now.</p>
      ) : (
        <ul className="-mx-2.5 -my-1">
          {offers.map((s) => (
            <li key={s.key}>
              <a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`Watch on ${s.name}, ${s.label}`} title={`Open ${s.name}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-white/[0.06]">
                <ServiceLogo name={s.name} logoPath={s.logo} w="w154" className="size-8 rounded-lg" />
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

/** Premiered / latest season (or next episode), ratings the hero doesn't carry, and links out. */
export function SideRest({ show, metacritic }: { show: Show; metacritic?: { value: number; count: number } }) {
  const ended = show.status === "Ended" || show.status === "Canceled";
  const latest = lastSeasonAir(show);
  const cells: { label: string; date: string }[] = [{ label: "Premiered", date: show.firstAirDate }];
  if (show.nextEpisode) cells.push({ label: show.nextEpisode.episode === 1 ? `Season ${show.nextEpisode.season} premieres` : "Next episode", date: show.nextEpisode.airDate });
  else if (ended) cells.push({ label: show.status === "Canceled" ? "Canceled after" : "Final episode", date: show.lastAirDate });
  else if (latest) cells.push({ label: "Latest season", date: latest });
  const links = [
    { href: `https://www.rottentomatoes.com/tv/${show.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`, label: "Rotten Tomatoes" },
    show.imdbId && { href: `https://www.imdb.com/title/${show.imdbId}/`, label: "IMDb" },
    show.imdbId && { href: `https://letterboxd.com/imdb/${show.imdbId}/`, label: "Letterboxd" },
    { href: `https://www.themoviedb.org/tv/${show.id}/watch?locale=US`, label: "TMDB" },
    show.homepage && { href: show.homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);
  return (
    <>
      <Section title="Release">
        <div className="flex gap-8">
          {cells.map((c) => (
            <div key={c.label} className="leading-snug">
              <small className="block text-xs text-fg-3">{c.label}</small>
              <b className="num text-[15px] font-medium">{fmtLongDate(c.date)}</b>
            </div>
          ))}
        </div>
        {show.nextEpisode && show.nextEpisode.airDate >= TODAY && <p className="mt-2.5 text-[13px] text-fg-3">Dates are US air dates; streaming services can post episodes earlier.</p>}
      </Section>
      {metacritic && (
        <Section title="Ratings">
          <ul>
            <li title={`Metascore · ${metacritic.count} critics`} className="min-w-0">
              <b className="num block whitespace-nowrap text-xl font-semibold leading-none tracking-[-0.02em]">{metacritic.value}</b>
              <span className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-fg-3">
                <i aria-hidden className="size-1.5 rounded-full" style={{ background: metacritic.value >= 61 ? "#5fc23a" : metacritic.value >= 40 ? "#f2b705" : "#e5392f" }} />
                Metacritic
              </span>
            </li>
          </ul>
        </Section>
      )}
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
      <p className="mt-8 border-t border-line pt-6 text-xs text-fg-3 max-[1179px]:hidden">{CREDIT}</p>
    </>
  );
}
