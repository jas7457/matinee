import type { Metadata } from "next";
import { SiteFooter } from "@/components/site-footer";
import { GRID } from "@/components/movie-card";
import { BrandHeader } from "./_components/brand-header";
import { ModeTheme } from "./_components/mode";
import { FilterBar, PageTitle } from "./_components/page-chrome";
import { PosterCard } from "./_components/poster-card";
import { BROWSE, scoresFor, seasonsLabel, showChip } from "./_data/shows";

export const metadata: Metadata = { title: "TV · Matinee", robots: { index: false, follow: false } };

/** TV browse (mockup): the header with the mode switcher, a title, the pill filter bar, and a poster grid of shows. Static fixtures, no API. */
export default function TvBrowse() {
  const shows = [...BROWSE].sort((a, b) => (b.nextEpisode?.airDate ?? b.lastAirDate ?? "").localeCompare(a.nextEpisode?.airDate ?? a.lastAirDate ?? ""));
  return (
    <>
      <ModeTheme mode="tv" />
      <BrandHeader mode="tv" active="streaming" />
      <main className="flex-1">
        <PageTitle title="Streaming" blurb="Shows you can watch tonight, with real scores." />
        <FilterBar
          pills={[{ label: "Views" }, { label: "All genres" }, { label: "English" }, { label: "Any status" }, { label: "Any length" }, { label: "Any score" }, { label: "Any way" }]}
          count={BROWSE.length}
          noun="shows"
        />
        <div className="wrap pt-8">
          <h2 className="mb-5 flex items-baseline gap-3 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em]">
            Latest seasons <small className="text-sm font-normal tracking-normal text-fg-3">Newest first</small>
          </h2>
          <div className={GRID}>
            {shows.map((s, i) => (
              <PosterCard
                key={s.id}
                href={`/tv-lab/brand/show/${s.id}`}
                title={s.name}
                posterPath={s.posterPath}
                color={s.color}
                chip={showChip(s)}
                sub={[s.network, seasonsLabel(s.nextEpisode?.episode === 1 ? s.seasons - 1 : s.seasons), s.genre].filter(Boolean).join(" · ")}
                scores={scoresFor(s.id)}
                services={s.services}
                priority={i < 6}
              />
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
