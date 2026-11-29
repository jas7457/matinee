import { Suspense } from "react";
import { db } from "@/db";
import { loadSections } from "@/lib/home-sections-data";
import { wantedSections, type SectionPrefs } from "@/lib/home-sections";
import type { MovieFilters } from "@/lib/movie-filters";
import type { ShowFilters } from "@/lib/show-filters";
import { Carousel, CarouselSkeleton } from "./carousel";

type Page = { scope: "home" | "theaters"; filters: MovieFilters } | { scope: "tv"; filters: ShowFilters };

async function Loaded({ page, prefs, userId }: { page: Page; prefs: SectionPrefs; userId: string | null }) {
  const sections = await loadSections(db, page, wantedSections(prefs, userId !== null), userId);
  return sections.length ? <Carousel sections={sections} signedIn={userId !== null} prefs={prefs} /> : null;
}

/**
 * The "For you" carousel for a browse page, for the `between` slot of `Controls` (between the services strip and the filter bar). Own Suspense
 * boundary: the list never waits for it, and its skeleton has the carousel's exact height so nothing jumps. Nothing on Coming soon, and nothing
 * (no skeleton) when the visitor has switched the carousel off or has no section that can apply (a signed-out visitor needs Trending or Popular).
 */
export function HomeSections({ page, prefs, userId, soon }: { page: Page; prefs: SectionPrefs; userId: string | null; soon: boolean }) {
  if (soon || wantedSections(prefs, userId !== null).length === 0) return null;
  return (
    <Suspense fallback={<CarouselSkeleton />}>
      <Loaded page={page} prefs={prefs} userId={userId} />
    </Suspense>
  );
}
