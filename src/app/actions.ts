"use server";

import { db } from "@/db";
import { getCountry } from "@/lib/country-db";
import type { CountryCode } from "@/lib/countries";
import { getSessionUser } from "@/lib/session";
import { applyHideRatings, parseFilters, type RawParams, type Scope } from "@/lib/movie-filters";
import { loadHideRatings } from "@/lib/hide-ratings-db";
import { queryMovies, type MoviePage } from "@/lib/movies-query";
import { parseShowFilters } from "@/lib/show-filters";
import { getViewForViewer } from "@/lib/shared-views";
import { queryShows, SHOW_PAGE_SIZE, type ShowPage } from "@/lib/shows-query";

/** The viewer's country, or the owner's when the page is somebody else's smart list (`viewId`: the server finds the list for this viewer, who may open it or not, and the owner's country itself). */
async function pageCountry(userId: string | null, viewId: unknown): Promise<CountryCode> {
  const own = await getCountry();
  if (typeof viewId !== "string") return own;
  const found = await getViewForViewer(db, userId, viewId).catch(() => null);
  return found ? found.ownerCountry : own;
}

/** Next page for endless scroll. `params` are the page's effective filters; `scope` is the page ("home" unless it's "theaters"). */
export async function loadMoreMovies(params: Record<string, string>, offset: number, scope?: Scope, sharedViewId?: string): Promise<MoviePage> {
  const raw: RawParams = typeof params === "object" && params ? params : {};
  const sc: Scope = scope === "theaters" ? "theaters" : "home";
  // Signed in: the next pages leave out the user's "Not interested" movies too (the session, never the request, says who),
  // and a spoiler-free user's pages carry no scores whatever the params ask for.
  const user = await getSessionUser();
  const country = await pageCountry(user?.id ?? null, sharedViewId);
  const hide = user ? await loadHideRatings(db, user.id).catch(() => true) : false;
  const f = applyHideRatings(parseFilters(raw, sc), hide);
  return queryMovies(db, f, {
    country,
    scope: sc,
    userId: user?.id,
    offset: Math.min(10000, Math.max(0, Math.floor(Number(offset)) || 0)),
  });
}

/** Next page of the TV list for endless scroll. `params` are the page's effective filters (`when=soon` = Coming soon); `offset` is how many shows the page already holds. */
export async function loadMoreShows(params: Record<string, string>, offset: number, sharedViewId?: string): Promise<ShowPage> {
  const raw: RawParams = typeof params === "object" && params ? params : {};
  const user = await getSessionUser();
  const country = await pageCountry(user?.id ?? null, sharedViewId);
  const hide = user ? await loadHideRatings(db, user.id).catch(() => true) : false;
  const f = applyHideRatings(parseShowFilters(raw), hide);
  const soon = f.when === "soon";
  const off = Math.min(10000, Math.max(0, Math.floor(Number(offset)) || 0));
  return queryShows(db, f, soon ? "soon" : "now", Math.floor(off / SHOW_PAGE_SIZE) + 1, { country, userId: user?.id });
}
