import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/controls";
import { CardSkeleton } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { parseFilters, type RawParams } from "@/lib/movie-filters";
import { getFilterOptions, queryMovies } from "@/lib/movies-query";
import { parsePrefs, PREFS_COOKIE } from "@/lib/prefs";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {/* Everything below reads the DB / search params at request time. */}
        <Suspense fallback={<HomeSkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  // Always render at request time: the DB is never touched while prerendering.
  await connection();
  const raw = await searchParams;
  // Saved prefs (my services, thresholds) fill in whatever the URL doesn't set.
  const prefs = parsePrefs((await cookies()).get(PREFS_COOKIE)?.value);
  // String-only effective params: for filtering, the controls, the endless-scroll action and the remount key.
  const params: Record<string, string> = { ...prefs };
  for (const [k, v] of Object.entries(raw)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s !== undefined) params[k] = s;
  }
  const filters = parseFilters(params);
  const [page, options] = await Promise.all([queryMovies(db, filters), getFilterOptions(db)]);

  return (
    <div className="space-y-8">
      <Controls options={options} params={params} />
      <MovieList key={JSON.stringify(params)} initialItems={page.items} initialHasMore={page.hasMore} params={params} />
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="skeleton h-8 w-48 rounded-md" />
        <div className="skeleton h-24 w-full rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 10 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
