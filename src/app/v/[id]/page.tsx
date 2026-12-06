import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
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
import { applyHideRatings, parseFilters, type RawParams } from "@/lib/movie-filters";
import { stripScoreParams } from "@/lib/hide-ratings";
import { getCountry } from "@/lib/country-db";
import { getHideRatings } from "@/lib/hide-ratings-db";
import { countMovies, getFilterOptions, queryMovies } from "@/lib/movies-query";
import { getViewForViewer } from "@/lib/shared-views";
import { parseShowFilters } from "@/lib/show-filters";
import { countShows, getShowFilterOptions, queryShows } from "@/lib/shows-query";
import { loadSummaryNames } from "@/lib/smart-list-data";
import { hasScoreRules, sinceDay, smartListHeading } from "@/lib/smart-list";
import { loadSmartLists } from "@/lib/smart-list-page";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { getDefaults } from "@/lib/user-prefs";
import { readSmartListUrl, viewId } from "@/lib/view-params";
import { getSessionUser } from "@/lib/session";
import { smartListMetadata } from "@/lib/page-title";
import { smartListMetadataFor } from "@/lib/smart-list-meta";
import { SharedSmartList } from "./shared";

// One lookup per request and viewer, shared by the metadata and the page.
const viewFor = cache((viewerId: string | null, id: string) => getViewForViewer(db, viewerId, id));

// Never indexed. The name is in the tab title only for someone who may open the list; the link preview shows it only when anyone may (private, friends and invited lists give the generic card). Both come from THIS visitor's own lookup: a blocked viewer gets the generic card.
export async function generateMetadata({ params }: PageProps<"/v/[id]">): Promise<Metadata> {
  await connection();
  const { id } = await params;
  try {
    const me = await getSessionUser();
    return await smartListMetadataFor(await viewFor(me?.id ?? null, id), () => loadSummaryNames(db));
  } catch {
    return smartListMetadata(null, null);
  }
}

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

async function Results({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<RawParams> }) {
  await connection();
  const { id } = await params;
  const [{ prefs: mine, user }, hide, country] = await Promise.all([getDefaults(), getHideRatings(), getCountry()]);
  // What this viewer may open: their own smart list, or one shared with them (friends / invited), or one anyone may open (link / public: signed out too).
  const found = await viewFor(user?.id ?? null, id);
  // Signed out and not something anyone may open: sign in and come back (the id is only echoed when it is a well-formed uuid), then decide.
  if (!found && !user) redirect(viewId.safeParse(id).success ? `/sign-in?next=${encodeURIComponent(`/v/${id}`)}` : "/sign-in");
  // Someone else's private list, a list not shared with this viewer, a blocked owner, a deleted one and a malformed id all look the same.
  if (!found) notFound();
  if (!user || found.access.role !== "owner") return <SharedSmartList data={found} viewerId={user?.id ?? null} country={country} />;
  // "Hide ratings": the list's score rules and score sort stay saved, but this user's page ignores them (and says so).
  const view = hide ? { ...found.view, params: stripScoreParams(found.view.params, true, { keepMinimums: true }) } : found.view;
  const scoreRulesHidden = hide && hasScoreRules(found.view.params);

  const tv = view.scope === "tv";
  // TV: "Released" is the first-air year, not the movie default you set in Settings.
  const { released: keepReleased, ...tvDefaults } = mine;
  const defaults = tv ? tvDefaults : mine;
  // The URL holds nothing while the list is shown as saved, and the filters on screen plus `edit=1` once they are edited (even when editing left no filter at all).
  const { url, since: visitDay } = readSmartListUrl(flattenParams(await searchParams, hide), view.params, defaults, view.scope);
  const filterParams = effectiveParams(defaults, url);
  // What is new is measured from the visit's day: the last look when the page was opened (an edit keeps it in the URL, so the header and the chips agree).
  const since = visitDay ?? sinceDay(view.seenAt);
  const smart = await loadSmartLists(user.id, view.scope, mine.services ?? "", country, hide);

  let fresh = 0;
  let total: number;
  let withOtherLanguages: number | null;
  let page: { items: Parameters<typeof MovieList>[0]["initialItems"]; hasMore: boolean };
  let options: Parameters<typeof FiltersProvider>[0]["options"];
  let saved: Parameters<typeof TitlesProvider>[0]["initial"];
  let soon: boolean;
  let sort: string;

  if (tv) {
    const f = applyHideRatings(parseShowFilters(filterParams), hide);
    soon = f.when === "soon";
    sort = f.sort;
    const scope = soon ? "soon" : "now";
    const [p, t, other, o, fr, st] = await Promise.all([
      queryShows(db, f, scope, 1, { country, userId: user.id }),
      countShows(db, f, country, scope, user.id),
      f.languages.length ? countShows(db, { ...f, languages: [] }, country, scope, user.id) : Promise.resolve(null),
      getShowFilterOptions(db, country, f, scope, user.id),
      soon ? Promise.resolve(0) : countShows(db, f, country, scope, user.id, since),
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
    const f = applyHideRatings(parseFilters(filterParams, scope), hide);
    soon = f.when === "soon";
    sort = f.sort;
    const [p, t, other, o, fr, st] = await Promise.all([
      queryMovies(db, f, { country, scope, userId: user.id }),
      countMovies(db, f, country, scope, user.id),
      f.languages.length ? countMovies(db, { ...f, languages: [] }, country, scope, user.id) : Promise.resolve(null),
      getFilterOptions(db, country, f, scope, user.id),
      soon ? Promise.resolve(0) : countMovies(db, f, country, scope, user.id, since),
      getTitleStates(db, user.id).catch(() => ({})),
    ]);
    page = p;
    total = t;
    withOtherLanguages = other;
    options = o;
    fresh = fr;
    saved = st;
  }

  const heading = smartListHeading(view.scope, soon, sort);

  const content = (
    <FiltersProvider
      key={view.id}
      scope={view.scope}
      options={options}
      defaults={defaults}
      keepReleased={tv ? keepReleased : undefined}
      url={url}
      total={total}
      otherLanguages={withOtherLanguages === null ? 0 : withOtherLanguages - total}
      signedIn
      hideRatings={hide}
      views={smart.views}
      viewSummaries={smart.summaries}
      viewFresh={smart.fresh}
      smartList={view}
      visitSince={since}
    >
      <SmartListProvider key={view.id} viewId={view.id}>
        <PosterGlow />
        <SmartListHead fresh={fresh} scoreRulesHidden={scoreRulesHidden} />
        <Controls />
        <EditedBar />
        <div className="wrap">
          <MovieList key={JSON.stringify(filterParams)} scope={view.scope} initialItems={page.items} initialHasMore={page.hasMore} params={filterParams} heading={heading} count={total} />
        </div>
      </SmartListProvider>
    </FiltersProvider>
  );
  return authEnabled() ? (
    <TitlesProvider initial={saved} signedIn hideRatings={hide}>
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
