import { Suspense } from "react";
import { db } from "@/db";
import { cachedPublicSections, cachedSeedSimilarIds } from "@/lib/home-sections-cache";
import { loadSections } from "@/lib/home-sections-data";
import { wantedSections, type SectionPrefs } from "@/lib/home-sections";
import type { MovieFilters } from "@/lib/movie-filters";
import type { ShowFilters } from "@/lib/show-filters";
import { Carousel } from "./carousel";
import { CarouselSkeleton } from "./skeleton";

type Page = { scope: "home" | "theaters"; filters: MovieFilters } | { scope: "tv"; filters: ShowFilters };

async function Loaded({ page, prefs, userId }: { page: Page; prefs: SectionPrefs; userId: string | null }) {
  const wanted = wantedSections(prefs, userId !== null);
  // Signed out: the same answer for everybody with these filters (cached for minutes). Signed in: the user's own lists, with the seed lookups cached.
  const sections = userId === null ? await cachedPublicSections(page, wanted) : await loadSections(db, page, wanted, userId, new Date(), { similarIds: cachedSeedSimilarIds });
  // Rendered even when empty: a signed-in refresh after hiding the last section must not unmount the Undo toast.
  return <Carousel sections={sections} signedIn={userId !== null} prefs={prefs} />;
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
