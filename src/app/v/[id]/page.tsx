import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { Controls } from "@/components/filters/controls";
import { FiltersProvider } from "@/components/filters-provider";
import { CardSkeleton, GRID } from "@/components/movie-card";
import { MovieList } from "@/components/movie-list";
import { PosterGlow } from "@/components/poster-glow";
import { EditedBar, SmartListHead, SmartListProvider } from "@/components/smart-list/smart-list-page";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { effectiveParams, flattenParams } from "@/lib/defaults";
import { FILTER_KEYS, parseFilters, type RawParams } from "@/lib/movie-filters";
import { countMovies, getFilterOptions, queryMovies } from "@/lib/movies-query";
import { getView } from "@/lib/saved-views";
import { parseShowFilters } from "@/lib/show-filters";
import { countShows, getShowFilterOptions, queryShows } from "@/lib/shows-query";
import { sinceDay } from "@/lib/smart-list";
import { loadSmartLists } from "@/lib/smart-list-page";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";
import { viewId, viewToUrlParams } from "@/lib/view-params";

// A smart list is private to its owner: never indexed, and its name never appears in the tab title (nothing about the list is known until it is read at request time).
export const metadata: Metadata = { title: "Smart list · Matinee", robots: { index: false, follow: false } };

export default function SmartListPage({ params, searchParams }: PageProps<"/v/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<ListSkeleton />}>
          <Results params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

/** The filter keys a smart list's page understands in its URL: present = the visitor is editing the saved list. */
const EDIT_KEYS = [...FILTER_KEYS, "status", "when"];

async function Results({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<RawParams> }) {
  await connection();
  const { id } = await params;
  const { prefs: mine, user } = await getDefaults();
  // Signed out: sign in and come back (the id is only echoed when it is a well-formed uuid).
  if (!user) redirect(viewId.safeParse(id).success ? `/sign-in?next=${encodeURIComponent(`/v/${id}`)}` : "/sign-in");
  // Someone else's list, a deleted one and a malformed id all look the same.
  const view = await getView(db, user.id, id);
  if (!view) notFound();

  const tv = view.scope === "tv";
  // TV: "Released" is the first-air year, not the movie default you set in Settings.
  const { released: keepReleased, ...tvDefaults } = mine;
  const defaults = tv ? tvDefaults : mine;
  // The URL holds nothing while the list is shown as saved, and only the filters on screen once they are edited.
  const raw = await searchParams;
  const query = flattenParams(raw);
  const editing = Object.keys(query).some((k) => EDIT_KEYS.includes(k));
  const url = editing ? Object.fromEntries(Object.entries(query).filter(([k]) => EDIT_KEYS.includes(k))) : viewToUrlParams(view.params, defaults, view.scope);
  const filterParams = effectiveParams(defaults, url);
  const since = sinceDay(view.seenAt);
  const smart = await loadSmartLists(user.id, view.scope, mine.services ?? "");

  let fresh = 0;
  let total: number;
  let withOtherLanguages: number | null;
  let page: { items: Parameters<typeof MovieList>[0]["initialItems"]; hasMore: boolean };
  let options: Parameters<typeof FiltersProvider>[0]["options"];
  let saved: Parameters<typeof TitlesProvider>[0]["initial"];
  let soon: boolean;
  let newestFirst: boolean;
  let sort: string;

  if (tv) {
    const f = parseShowFilters(filterParams);
    soon = f.when === "soon";
    newestFirst = f.sort === "newest";
    sort = f.sort;
    const scope = soon ? "soon" : "now";
    const [p, t, other, o, fr, st] = await Promise.all([
      queryShows(db, f, scope, 1, { userId: user.id }),
      countShows(db, f, scope, user.id),
      f.languages.length ? countShows(db, { ...f, languages: [] }, scope, user.id) : Promise.resolve(null),
      getShowFilterOptions(db, f, scope, user.id),
      soon ? Promise.resolve(0) : countShows(db, f, scope, user.id, since),
      getTitleStates(db, user.id, undefined, "tv").catch(() => ({})),
    ]);
    page = p;
    total = t;
    withOtherLanguages = other;
    options = { ...o, genres: o.genres.map((g) => ({ id: g.id, name: g.name, movieCount: g.showCount })) };
    fresh = fr;
    saved = keyStates(st, "tv");
  } else {
    const scope = view.scope as "home" | "theaters";
    const f = parseFilters(filterParams, scope);
    soon = f.when === "soon";
    newestFirst = f.sort === "newest";
    sort = f.sort;
    const [p, t, other, o, fr, st] = await Promise.all([
      queryMovies(db, f, { scope, userId: user.id }),
      countMovies(db, f, scope, user.id),
      f.languages.length ? countMovies(db, { ...f, languages: [] }, scope, user.id) : Promise.resolve(null),
      getFilterOptions(db, f, scope, user.id),
      soon ? Promise.resolve(0) : countMovies(db, f, scope, user.id, since),
      getTitleStates(db, user.id).catch(() => ({})),
    ]);
    page = p;
    total = t;
    withOtherLanguages = other;
    options = o;
    fresh = fr;
    saved = st;
  }

  const heading = tv
    ? soon
      ? newestFirst ? "Premiering soon" : sort === "popular" ? "Most anticipated" : "Coming soon"
      : "All streaming"
    : view.scope === "theaters"
      ? soon
        ? newestFirst ? "Opening soon" : sort === "popular" ? "Most anticipated" : "Coming soon"
        : "In theaters"
      : soon
        ? newestFirst ? "Arriving soon" : sort === "popular" ? "Most anticipated" : "Coming soon"
        : "All at home";

  const content = (
    <FiltersProvider
      scope={view.scope}
      options={options}
      defaults={defaults}
      keepReleased={tv ? keepReleased : undefined}
      url={url}
      total={total}
      otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total}
      signedIn
      views={smart.views}
      viewSummaries={smart.summaries}
      viewFresh={smart.fresh}
      smartList={view}
    >
      <SmartListProvider viewId={view.id} since={soon || fresh === 0 ? null : since}>
        <PosterGlow />
        <SmartListHead fresh={fresh} />
        <Controls />
        <EditedBar />
        <div className="wrap">
          <MovieList key={JSON.stringify(filterParams)} scope={view.scope} initialItems={page.items} initialHasMore={page.hasMore} params={filterParams} heading={heading} count={total} />
        </div>
      </SmartListProvider>
    </FiltersProvider>
  );
  return authEnabled() ? (
    <TitlesProvider initial={saved} signedIn>
      {content}
    </TitlesProvider>
  ) : (
    content
  );
}

function ListSkeleton() {
  return (
    <>
      <div className="wrap pb-3 pt-5">
        <div className="skeleton mb-3 h-3 w-40 rounded" />
        <div className="skeleton h-9 w-72 max-w-full rounded" />
      </div>
      <div className="border-y border-line">
        <div className="wrap flex h-16 items-center">
          <div className="skeleton h-14 w-[600px] max-w-full rounded-2xl" />
        </div>
      </div>
      <div className="wrap mt-9">
        <div className={GRID}>
          {Array.from({ length: 10 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </div>
    </>
  );
}
