import { ChevronDown } from "@/components/icons";
import { SiteFooter } from "@/components/site-footer";
import { GroupedHeader, type NavKey } from "./grouped-header";
import { GRID, PosterCard } from "./poster-card";
import { browseMovies, browseShows } from "../_data/shows";

/** A static copy of the site's filter pill (no popovers: this is a mock). */
function Pill({ children, active = false }: { children: string; active?: boolean }) {
  return (
    <button type="button" className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${active ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}>
      {children}
      <ChevronDown className={`size-3 ${active ? "opacity-70" : "text-fg-3"}`} />
    </button>
  );
}

function FilterBar({ pills, sort, total, noun }: { pills: string[]; sort: string; total: number; noun: string }) {
  return (
    <div className="sticky top-0 z-40 border-b border-line bg-[rgb(9_13_32/0.72)] backdrop-blur-[20px] backdrop-saturate-[1.8]">
      <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
        <div role="toolbar" aria-label="Filters" className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:pr-7 max-[700px]:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
          {pills.map((p) => (
            <Pill key={p}>{p}</Pill>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap text-sm text-fg-3">
          <span className="hidden min-[901px]:inline">
            <b className="num font-semibold text-fg-2">{total}</b> {noun}
          </span>
          <Pill>{sort}</Pill>
        </div>
      </div>
    </div>
  );
}

const COPY: Record<Exclude<NavKey, null>, { title: string; blurb: string; switch?: boolean }> = {
  "movies-home": { title: "At home", blurb: "New movies you can watch tonight, with real scores.", switch: true },
  "movies-theaters": { title: "In theaters", blurb: "What’s playing in US theaters now, with real scores. No showtimes.", switch: true },
  "tv-streaming": { title: "Streaming", blurb: "TV shows you can watch tonight, with real scores." },
  "tv-new": { title: "New seasons", blurb: "Shows that just came back, and the ones coming back soon." },
};

/** Browse page shell: header (grouped nav) + title + filter bar + poster grid. Movies and TV share it. */
export function Browse({ active }: { active: Exclude<NavKey, null> }) {
  const tv = active.startsWith("tv");
  const c = COPY[active];
  const shows = tv ? browseShows() : [];
  const movies = tv ? [] : browseMovies();
  return (
    <>
      <GroupedHeader active={active} />
      <main className="flex-1">
        <div className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:text-[24px]">{c.title}</h1>
            {c.switch && (
              <div role="radiogroup" aria-label="View" className="inline-flex rounded-xl border border-line bg-bg p-[3px] shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)]">
                {["Now", "Coming soon"].map((o, i) => (
                  <span key={o} role="radio" aria-checked={i === 0} className={`grid h-[30px] place-items-center whitespace-nowrap rounded-[9px] px-3.5 text-[13px] font-medium ${i === 0 ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2"}`}>
                    {o}
                  </span>
                ))}
              </div>
            )}
          </div>
          <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3">{c.blurb}</p>
        </div>
        <FilterBar
          pills={tv ? ["Views", "All genres", "English", "Any status", "Any length", "Scores", "Any way"] : ["Views", "All genres", "English", "Any year", "Any length", "Scores", "Any way"]}
          sort={active === "tv-new" ? "Soonest" : "Newest"}
          total={tv ? shows.length : movies.length}
          noun={tv ? "shows" : "movies"}
        />
        <div className="wrap pt-6 max-[700px]:pt-5">
          <ul className={GRID}>
            {shows.map((s, i) => (
              <li key={s.id}>
                <PosterCard title={s.name} posterPath={s.posterPath} chip={active === "tv-new" ? "New season" : s.year} meta={s.genre} scores={s} href={s.hasPage ? `/tv-lab/grouped/show/${s.id}` : undefined} priority={i < 6} />
              </li>
            ))}
            {movies.map((m, i) => (
              <li key={m.id}>
                <PosterCard title={m.title} posterPath={m.posterPath} chip={m.year} scores={m} href={`/movie/${m.id}`} priority={i < 6} />
              </li>
            ))}
          </ul>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
