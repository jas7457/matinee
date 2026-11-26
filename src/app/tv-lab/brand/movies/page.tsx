import type { Metadata } from "next";
import { SiteFooter } from "@/components/site-footer";
import { GRID } from "@/components/movie-card";
import { fmtRuntime, fmtShort } from "@/lib/format";
import { BrandHeader } from "../_components/brand-header";
import { FilterBar, PageTitle } from "../_components/page-chrome";
import { PosterCard } from "../_components/poster-card";
import { MOVIES, movieScores, TODAY } from "../_data/shows";

export const metadata: Metadata = { title: "Movies · Matinee", robots: { index: false, follow: false } };

/** The Movies side (mockup): today's At Home page with the same header as the TV side, so the mode switch can be judged in both directions. */
export default function MoviesHome() {
  return (
    <>
      <BrandHeader mode="movies" active="home" />
      <main className="flex-1">
        <PageTitle title="At home" blurb="New movies you can watch tonight, with real scores." switcher={["Now", "Coming soon"]} />
        <FilterBar
          pills={[{ label: "Views" }, { label: "All genres" }, { label: "English" }, { label: "Any year" }, { label: "Any length" }, { label: "Any score" }, { label: "Any way" }]}
          count={11274}
          noun="movies"
        />
        <div className="wrap pt-8">
          <h2 className="mb-5 flex items-baseline gap-3 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em]">
            New this week <small className="text-sm font-normal tracking-normal text-fg-3">Newest first</small>
          </h2>
          <div className={GRID}>
            {MOVIES.map((m, i) => (
              <PosterCard
                key={m.id}
                href="#"
                title={m.title}
                posterPath={m.posterPath}
                color={m.color}
                chip={fmtShort(m.releaseDate, TODAY)}
                sub={[fmtRuntime(m.runtime), m.genre].filter(Boolean).join(" · ")}
                scores={movieScores(m.id)}
                services={m.services}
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
