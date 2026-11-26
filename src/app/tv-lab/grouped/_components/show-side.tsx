import type { ReactNode } from "react";
import { Section } from "@/components/movie-detail/cards";
import { External } from "@/components/icons";
import { fmtCount, fmtDate } from "@/lib/format";
import type { Show } from "../_data/shows";
import { plural } from "./show-format";

const CREDIT = (
  <>
    Scores from MDBList and Rotten Tomatoes; show data from TMDB. Streaming data provided by{" "}
    <a href="https://www.justwatch.com" target="_blank" rel="noopener noreferrer" className="text-fg-2 transition-colors hover:text-fg">
      JustWatch
    </a>
  </>
);

/** The sidebar under Where to watch: Run (first aired / latest season), Ratings, Links. Same sections as a movie's Release / Ratings / Links. */
export function SideRest({ show }: { show: Show }) {
  const mc = show.scores.metacritic;
  const tmdb = show.scores.tmdb;
  const ratings: { name: string; value: ReactNode; dot?: string; title: string }[] = [
    { name: "Metacritic", value: mc.value, dot: mc.value >= 61 ? "#5fc23a" : mc.value >= 40 ? "#f2b705" : "#e5392f", title: `Metascore · ${fmtCount(mc.count, "critic")}` },
    {
      name: "TMDB",
      value: (
        <>
          {tmdb.value}
          <small className="text-[13px] font-normal text-fg-3">%</small>
        </>
      ),
      title: `User score · ${fmtCount(tmdb.count, "vote")}`,
    },
  ];
  const links = [
    { href: `https://www.rottentomatoes.com${show.rtPath}`, label: "Rotten Tomatoes" },
    show.imdbId && { href: `https://www.imdb.com/title/${show.imdbId}/`, label: "IMDb" },
    { href: `https://www.themoviedb.org/tv/${show.id}/watch?locale=US`, label: "TMDB" },
    show.homepage && { href: show.homepage, label: "Official site" },
  ].filter((l): l is { href: string; label: string } => !!l);
  const last = show.latestSeason;
  return (
    <>
      <Section title="Run">
        <div className="flex gap-8">
          <div className="leading-snug">
            <small className="block text-xs text-fg-3">First aired</small>
            <b className="num text-[15px] font-medium">{fmtDate(show.firstAirDate)}</b>
          </div>
          {last && (
            <div className="leading-snug">
              <small className="block text-xs text-fg-3">Latest season</small>
              <b className="num text-[15px] font-medium">{fmtDate(last.airDate)}</b>
            </div>
          )}
        </div>
        <p className="mt-2.5 text-[13px] text-fg-3">
          {plural(show.seasons, "season")}, {plural(show.episodes, "episode")}
        </p>
      </Section>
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
