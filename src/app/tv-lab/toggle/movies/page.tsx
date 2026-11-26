import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site-footer";
import { movieCards } from "../_data/shows";
import { FilterBar, GRID, GridHeading, NowSoon, PosterCard } from "../_components/browse";
import { LabHeader, SectionHead } from "../_components/nav";

export const metadata: Metadata = { title: "Movies · Matinee", robots: { index: false, follow: false } };

export default function MoviesSide({ searchParams }: PageProps<"/tv-lab/toggle/movies">) {
  return (
    <Suspense fallback={null}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).s;
  const theaters = (Array.isArray(raw) ? raw[0] : raw) === "theaters";
  const section = theaters ? "theaters" : "home";
  const items = movieCards();
  return (
    <>
      <LabHeader mode="movies" active={section} />
      <main className="flex-1">
        <SectionHead mode="movies" active={section}>
          <NowSoon />
        </SectionHead>
        <FilterBar pills={["Views", "All genres", "English", "Any year", "Any length", "Minimum scores", "Any way"]} count={items.length} noun="movies" sort="Newest" />
        <div className="wrap">
          <div className="mt-8 min-[701px]:mt-[34px]">
            <GridHeading count={items.length} noun="movies">
              {theaters ? "In theaters" : "All at home"}
            </GridHeading>
          </div>
          <div className={GRID}>
            {items.map((m, i) => (
              <PosterCard key={m.id} priority={i < 6} c={{ title: m.title, posterPath: m.posterPath, chip: m.chip, sub: m.sub, scores: m.scores, services: m.services, href: null }} />
            ))}
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
