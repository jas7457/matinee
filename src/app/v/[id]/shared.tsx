import Link from "next/link";
import { db } from "@/db";
import { Avatar } from "@/components/account/account-menu";
import { FiltersProvider } from "@/components/filters-provider";
import { VisibilityIcon, VISIBILITY_LABEL } from "@/components/lists/list-ui";
import { MovieList } from "@/components/movie-list";
import { PosterGlow } from "@/components/poster-glow";
import { TitlesProvider } from "@/components/titles-provider";
import { authEnabled } from "@/lib/auth-config";
import { applyHideRatings, parseFilters } from "@/lib/movie-filters";
import { SCORE_FILTER_HIDDEN_TEXT, stripScoreParams } from "@/lib/hide-ratings";
import { loadHideRatings } from "@/lib/hide-ratings-db";
import { countMovies, queryMovies } from "@/lib/movies-query";
import { parseShowFilters } from "@/lib/show-filters";
import { countShows, queryShows } from "@/lib/shows-query";
import type { ViewForViewer } from "@/lib/shared-views";
import { hasScoreRules, SCOPE_LABEL, smartListHeading, summarizeView } from "@/lib/smart-list";
import { loadSummaryNames, namesFor } from "@/lib/smart-list-data";
import { keyStates } from "@/lib/title-key";
import { getTitleStates } from "@/lib/titles";
import { countryName, type CountryCode } from "@/lib/countries";
import { resolveViewParams } from "@/lib/view-params";

/**
 * Somebody else's smart list, as a viewer sees it: the OWNER's results (the saved filters, with "Follow my services" meaning the owner's
 * services at this moment), read only. No filter bar, no Edited bar, no "new since", no menu: a viewer can't edit, pin, rename, share or
 * delete. The viewer's own "Not interested" titles are left out (their own taste, and it never reveals the owner's).
 * Availability and dates are the OWNER's country's too (it is the owner's result: their services in their country); a quiet note says so
 * when that is not the viewer's country (`country` is the viewer's).
 */
export async function SharedSmartList({ data, viewerId, country }: { data: ViewForViewer; viewerId: string | null; country: CountryCode }) {
  const { view, owner, ownerServices, ownerCountry } = data;
  // "Hide ratings" is the VIEWER's setting: the owner's score rules and score sort are ignored for them (and said so below).
  const hide = viewerId ? await loadHideRatings(db, viewerId).catch(() => true) : false;
  const params = stripScoreParams(resolveViewParams(view.params, ownerServices), hide, { keepMinimums: true });
  const tv = view.scope === "tv";
  const soon = params.when === "soon";

  let total: number;
  let page: { items: Parameters<typeof MovieList>[0]["initialItems"]; hasMore: boolean };
  let sort: string;
  let saved: Parameters<typeof TitlesProvider>[0]["initial"] = {};
  if (tv) {
    const f = applyHideRatings(parseShowFilters(params), hide);
    sort = f.sort;
    const scope = soon ? "soon" : "now";
    const [p, t, st] = await Promise.all([queryShows(db, f, scope, 1, { country: ownerCountry, userId: viewerId }), countShows(db, f, ownerCountry, scope, viewerId), viewerId ? getTitleStates(db, viewerId, undefined, "tv").catch(() => ({})) : Promise.resolve({})]);
    page = p;
    total = t;
    saved = keyStates(st, "tv");
  } else {
    const scope = view.scope as "home" | "theaters";
    const f = applyHideRatings(parseFilters(params, scope), hide);
    sort = f.sort;
    const [p, t, st] = await Promise.all([queryMovies(db, f, { country: ownerCountry, scope, userId: viewerId }), countMovies(db, f, ownerCountry, scope, viewerId), viewerId ? getTitleStates(db, viewerId).catch(() => ({})) : Promise.resolve({})]);
    page = p;
    total = t;
    saved = st;
  }
  const names = await loadSummaryNames(db);
  const summary = summarizeView(params, view.scope, namesFor(names, view.scope), undefined, hide);
  const unit = tv ? (total === 1 ? "show" : "shows") : total === 1 ? "movie" : "movies";

  const content = (
    // No filter bar here: the provider is only what the grid needs. The list's `when` is part of what it shows.
    <FiltersProvider key={view.id} scope={view.scope} options={{ services: [], genres: [], languages: [] }} defaults={{}} url={soon ? { when: "soon" } : {}} total={total} otherLanguages={0} signedIn={!!viewerId} hideRatings={hide}>
      <PosterGlow />
      <div className="wrap pb-1 pt-4 min-[701px]:pt-5">
        <p className="text-[13px] text-fg-3">
          Smart list · {SCOPE_LABEL[view.scope]}
          {owner.handle ? (
            <>
              {" · by "}
              <Link href={`/u/${owner.handle}`} className="inline-flex items-center gap-1.5 align-middle text-fg-2 transition-colors hover:text-fg">
                <Avatar name={owner.name} image={owner.image} className="size-4 text-[8px]" />
                @{owner.handle}
              </Link>
            </>
          ) : (
            ` · by ${owner.name}`
          )}
        </p>
        <h1 className="mt-1 break-words text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] min-[701px]:text-[36px]">{view.name}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-fg-3">
          <span>
            <b className="num font-semibold text-fg-2">{total}</b> {unit}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[13px]">
            <VisibilityIcon v={view.visibility} />
            {view.visibility === "link" || view.visibility === "public" ? VISIBILITY_LABEL[view.visibility] : "Shared with you"}
          </span>
        </p>
        <p className="mt-2 max-w-[68ch] break-words text-[14px] leading-snug text-fg-3">{summary}</p>
        {ownerCountry !== country && <p className="mt-1 text-[13px] text-fg-3">Availability in {countryName(ownerCountry)}.</p>}
        {hide && hasScoreRules(view.params) && <p className="mt-1 text-[13px] text-fg-3">{SCORE_FILTER_HIDDEN_TEXT}</p>}
      </div>
      <div className="wrap">
        <MovieList scope={view.scope} initialItems={page.items} initialHasMore={page.hasMore} params={params} heading={smartListHeading(view.scope, soon, sort)} count={total} readOnly sharedViewId={view.id} />
      </div>
    </FiltersProvider>
  );
  return authEnabled() ? (
    <TitlesProvider initial={saved} signedIn={!!viewerId} hideRatings={hide}>
      {content}
    </TitlesProvider>
  ) : (
    content
  );
}
