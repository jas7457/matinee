import { SiteFooter } from "@/components/site-footer";
import { addDays } from "@/lib/format";
import { ChevronDown } from "./icons";
import { Header, type Medium } from "./header";
import { PosterCard } from "./poster-card";
import { FULL_IDS, TODAY, allMovies, allShows, dShort, showScores, type Show } from "../_data";
import { BASE } from "./media-dock";

const GRID = "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-[30px] lg:grid-cols-4 xl:grid-cols-5 3xl:grid-cols-6";

const COPY = {
  movies: { title: "At home", blurb: "New movies you can watch tonight, with real scores.", pills: ["Views", "All genres", "English", "Any year", "Any length", "Minimum scores", "How you watch"], count: "movies" },
  tv: { title: "Streaming", blurb: "Series you can watch tonight, with real scores.", pills: ["Views", "All genres", "English", "Any status", "Any network", "Minimum scores", "How you watch"], count: "shows" },
} as const;

function Pill({ children, active = false }: { children: string; active?: boolean }) {
  return (
    <button type="button" className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium transition-colors duration-150 ${active ? "bg-fg text-bg hover:bg-fg-2" : "bg-white/[0.07] text-fg hover:bg-white/[0.11]"}`}>
      {children}
      <ChevronDown className={`size-3 ${active ? "opacity-70" : "text-fg-3"}`} />
    </button>
  );
}

/** The Now / Coming soon switch of the real page title row (static here). */
function WhenSwitch() {
  return (
    <div role="radiogroup" aria-label="View" className="inline-flex rounded-xl border border-line bg-bg p-[3px] shadow-[inset_0_1px_3px_rgb(0_0_0/0.45)]">
      {["Now", "Coming soon"].map((l, i) => (
        <button key={l} type="button" role="radio" aria-checked={i === 0} className={`h-[30px] whitespace-nowrap rounded-[9px] px-3.5 text-[13px] font-medium ${i === 0 ? "bg-s3 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.55),0_0_0_1px_var(--line-2)]" : "text-fg-2"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

const showChip = (s: Show) => {
  if (s.nextEpisode && s.nextEpisode.episode > 1) return `New ep · ${dShort(s.nextEpisode.airDate)}`;
  const latest = s.seasonList.filter((x) => x.airDate && x.airDate <= TODAY).at(-1);
  return latest?.airDate ? `S${latest.n} · ${dShort(latest.airDate)}` : "";
};

/** Header + title + filter bar + poster grid: a World's browse page. Only the data and the section names differ between worlds. */
export function Browse({ medium }: { medium: Medium }) {
  const c = COPY[medium];
  const shows = allShows().sort((a, b) => (b.lastAirDate ?? "").localeCompare(a.lastAirDate ?? ""));
  const movies = allMovies()
    .map((m) => ({ ...m, home: addDays(m.releaseDate, 70) }))
    .sort((a, b) => b.home.localeCompare(a.home));
  const total = medium === "tv" ? shows.length : movies.length;
  return (
    <>
      <div className="relative flex-1">
        <Header medium={medium} active={medium === "tv" ? "streaming" : "home"} />
        <main>
          <div className="wrap pb-5 pt-1.5 max-[700px]:pb-4 max-[700px]:pt-0">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
              <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] max-[700px]:text-[24px]">{c.title}</h1>
              <WhenSwitch />
            </div>
            <p className="mt-2.5 max-w-[60ch] text-[15px] leading-snug text-fg-3">{c.blurb}</p>
          </div>
          <div className="sticky top-0 z-40 border-b border-line bg-[rgb(9_13_32/0.72)] backdrop-blur-[20px] backdrop-saturate-[1.8]">
            <div className="wrap flex h-16 items-center gap-3 max-[700px]:h-[60px]">
              <div role="toolbar" aria-label="Filters" className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto max-[700px]:flex-1 max-[700px]:pr-7 max-[700px]:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
                {c.pills.map((p) => (
                  <Pill key={p}>{p}</Pill>
                ))}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-3 max-[700px]:ml-0">
                <span className="num hidden text-[13px] text-fg-3 min-[1100px]:inline">
                  {total} {c.count}
                </span>
                <Pill>Newest</Pill>
              </div>
            </div>
          </div>
          <div className="wrap pt-6">
            <div className={GRID}>
              {medium === "tv"
                ? shows.map((s, i) => {
                    const sc = showScores(s.id);
                    return (
                      <PosterCard
                        key={s.id}
                        href={FULL_IDS.includes(s.id) ? `${BASE}/show/${s.id}` : undefined}
                        title={s.name}
                        posterPath={s.posterPath}
                        color={s.palette?.dominant ?? null}
                        chip={showChip(s)}
                        sub={`${s.seasons} ${s.seasons === 1 ? "season" : "seasons"} · ${s.genres[0] ?? ""}`}
                        providers={s.providers}
                        scores={sc}
                        priority={i < 6}
                      />
                    );
                  })
                : movies.map((m, i) => (
                    <PosterCard
                      key={m.id}
                      title={m.title}
                      posterPath={m.posterPath}
                      color={m.color}
                      chip={m.home < "2025-01-01" ? m.home.slice(0, 4) : `Home ${dShort(m.home)}`}
                      sub={`${Math.floor(m.runtime / 60)}h ${String(m.runtime % 60).padStart(2, "0")}m · ${m.genre ?? ""}`}
                      providers={m.providers}
                      scores={m}
                      priority={i < 6}
                    />
                  ))}
            </div>
          </div>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
