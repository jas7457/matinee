"use client";

import { createContext, useContext, useMemo, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { saveDefaults } from "@/app/account-actions";
import { usesCompactServices } from "@/lib/filter-labels";
import { applyChanges, BUILTIN_PREFS, effectiveParams, explicitParams, prefsFromParams } from "@/lib/defaults";
import { DEFAULT_THRESHOLDS, type Scope, type When } from "@/lib/movie-filters";
import type { FilterOptions } from "@/lib/movies-query";
import type { SavedView } from "@/lib/saved-views";
import { EDIT_PARAM, matchesView, smartListQuery, viewToUrlParams, type ViewScope } from "@/lib/view-params";
import { PREF_KEYS, writePrefs, type PrefKey, type Prefs } from "@/lib/prefs";

/** The pages that use the filter bar. */
export type FilterScope = Scope | "tv";
export type ThresholdKey = "critics" | "audience" | "votes";
export const THRESHOLD_DEFAULTS: Record<ThresholdKey, number> = {
  critics: DEFAULT_THRESHOLDS.minCritics,
  audience: DEFAULT_THRESHOLDS.minAudience,
  votes: DEFAULT_THRESHOLDS.minVotes,
};

type Ctx = {
  /** Which page: At Home (default), In Theaters (no services, no "how you watch", its own sorts) or TV ("Streaming": shows, its own sorts, a Status filter). */
  scope: FilterScope;
  /** The smart-lists scope of the page: the same as `scope` (movies at home, in theaters, TV). */
  viewScope: ViewScope;
  /** The page's view: what's out now, or coming soon (`?when=soon`). */
  when: When;
  options: FilterOptions;
  /** Effective params (the URL on top of my defaults). Updates instantly on interaction, before the server answers. */
  params: Record<string, string>;
  /** Matching movies / how many more match if every language were allowed. */
  total: number;
  otherLanguages: number;
  pending: boolean;
  csv: (key: string) => string[];
  /** English only unless `lang` says otherwise; [] = any language. */
  languages: string[];
  /** The review-count minimum in effect (the page's choice, else my default). */
  threshold: (k: ThresholdKey) => number;
  /** My default for a review-count minimum (profile / cookie, else built-in). */
  defaultThreshold: (k: ThresholdKey) => number;
  /** The page changed this filter away from my defaults (it is in the URL). */
  changed: (key: string) => boolean;
  set: (key: string, value: string | null) => void;
  toggle: (key: string, current: string[], v: string) => void;
  toggleLang: (code: string) => void;
  /** Clear a set of keys at once (e.g. all "min score" sliders). */
  clear: (keys: string[]) => void;
  reset: () => void;
  /** The URL holds a change on top of my defaults (shows Reset). */
  anyActive: boolean;
  /** Services / language / minimums on the page differ from my defaults (shows "Save as default"). */
  canSaveDefaults: boolean;
  /** The signed-in user's smart lists on every page (empty when signed out); the menu groups them by page. */
  views: SavedView[];
  /** One-line summaries of the lists' filters by id (built on the server with the right genre and service names). */
  viewSummaries: Record<string, string>;
  /** How many titles are new in each pinned list of this page (by id), for the pill's badge. */
  viewFresh: Record<string, number>;
  /** On a smart list's own page (`/v/<id>`): the list being shown. `edited` = the filters on screen differ from the saved ones. */
  smartList: { view: SavedView; edited: boolean; /** The day this visit's "New" is measured from (null once "Mark as seen" ended the visit). */ visit: string | null; endVisit: () => void } | null;
  signedIn: boolean;
  /** "Hide ratings" (spoiler-free): no Score pill, no score sorts. The server already ignores score params and sorts for this user. */
  hideRatings: boolean;
  /** My saved services (profile defaults; empty when signed out, where only the browser's cookie can hold them). */
  savedServices: string[];
  /** Signed in with saved services: the big "My services" tile row gives way to the compact Services pill in the filter bar. */
  compactServices: boolean;
  /** Make the page's services / language / minimums my defaults (profile when signed in, else this browser's cookie). */
  saveAsDefault: () => void;
};

/** The URL params that show a smart list on top of my defaults (what the page renders when the URL has no filters of its own). */
const viewToUrl = (v: SavedView, mine: Prefs, scope: FilterScope) => viewToUrlParams(v.params, mine, scope);

const NO_VIEWS: SavedView[] = [];
const NO_MAP = {};
const FiltersCtx = createContext<Ctx | null>(null);
export function useFilters() {
  const c = useContext(FiltersCtx);
  if (!c) throw new Error("useFilters outside <FiltersProvider>");
  return c;
}

/**
 * Filter state lives in the URL (shareable), but the URL holds only what the visitor changed on the page. "My defaults"
 * (services, language, review-count minimums) come from the server (profile, else the prefs cookie), are never written into
 * the URL, and "Reset" goes back to them. Every change navigates; the server re-renders the results.
 * `url` = the explicit params of this page, `defaults` = my defaults.
 */
export function FiltersProvider({
  scope = "home",
  options,
  defaults,
  url,
  total,
  otherLanguages,
  signedIn,
  hideRatings = false,
  views = NO_VIEWS,
  viewSummaries = NO_MAP,
  viewFresh = NO_MAP,
  smartList: smartListView = null,
  visitSince = null,
  keepReleased,
  children,
}: {
  scope?: FilterScope;
  options: FilterOptions;
  defaults: Prefs;
  url: Record<string, string>;
  total: number;
  otherLanguages: number;
  signedIn: boolean;
  /** The signed-in user has "Hide ratings" on (Settings → Browsing). */
  hideRatings?: boolean;
  views?: SavedView[];
  viewSummaries?: Record<string, string>;
  viewFresh?: Record<string, number>;
  /** The smart list this page shows (`/v/<id>`): its filters are the page's starting point, any change in the URL is an edit of them. */
  smartList?: SavedView | null;
  /** On a smart list's page: the day this visit's "New" is measured from. It rides in the URL's edit marker, so the header and the chips keep agreeing while the list is edited. */
  visitSince?: string | null;
  /** TV: "Released" there is the first-air year, not a default you set for movies. The movie default (kept as is when saving defaults from this page). */
  keepReleased?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  // Controls reflect a change immediately; they settle on the server's answer.
  // `do` is a pending action travelling through sign-in (e.g. save a view), and `edit` the marker of an edited smart list; neither is a filter.
  const cleanUrl = useMemo(() => Object.fromEntries(Object.entries(url).filter(([k]) => k !== "do" && k !== EDIT_PARAM)), [url]);
  const [state, setState] = useOptimistic({ url: cleanUrl, defaults });
  const [visit, setVisit] = useState(visitSince);

  const value = useMemo<Ctx>(() => {
    const { url: view, defaults: mine } = state;
    const params = effectiveParams(mine, view);
    const csv = (k: string) => (params[k] ? params[k].split(",").filter(Boolean) : []);
    const when: When = params.when === "soon" ? "soon" : "now";
    const langParam = params.lang;
    const languages = langParam === undefined ? ["en"] : langParam === "all" || langParam === "" ? [] : langParam.split(",").filter(Boolean);

    function navigate(changed: Record<string, string>, nextDefaults: Prefs = mine, after?: Promise<unknown>) {
      // A smart list's page: back to the saved filters is the bare path; anything else carries `edit=1`, so editing down to the defaults (no filter params left) still reads as an edit.
      const query = smartListView ? smartListQuery(changed, smartListView.params, nextDefaults, scope, visit) : changed;
      const qs = new URLSearchParams(query ?? {}).toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      // Same URL (e.g. only my defaults changed): replace() may not refetch, so refresh the server render.
      const same = target === window.location.pathname + window.location.search;
      startTransition(async () => {
        setState({ url: changed, defaults: nextDefaults });
        await after;
        if (same) router.refresh();
        else router.replace(target, { scroll: false });
      });
    }

    const explicit = explicitParams(view, mine);
    const savedServices = mine.services ? mine.services.split(",").filter(Boolean) : [];
    const defaultThreshold = (k: ThresholdKey) => {
      const n = Number(mine[k as PrefKey] ?? BUILTIN_PREFS[k as PrefKey]);
      return Number.isFinite(n) ? n : THRESHOLD_DEFAULTS[k];
    };
    const tv = scope === "tv";
    const savedCsv = savedServices.join(",");
    const edited = !!smartListView && !matchesView(params, smartListView.params, scope, savedCsv);
    // On a smart list's page the list's own filters are not "changes": Reset (back to the list) appears only once it is edited.
    const anyActive = smartListView ? edited : Object.keys(explicit).length > 0;
    const prefKeys = (PREF_KEYS as readonly string[]).filter((k) => !(tv && k === "released"));
    const { released: _released, ...prefsNoReleased } = prefsFromParams(params);
    void _released;
    const effectivePrefs: Prefs = tv ? { ...prefsNoReleased, ...(keepReleased ? { released: keepReleased } : {}) } : prefsFromParams(params);
    const canSaveDefaults = !smartListView && prefKeys.some((k) => k in explicit);

    return {
      scope,
      viewScope: scope,
      when,
      options,
      params,
      total,
      otherLanguages,
      pending,
      csv,
      languages,
      threshold: (k) => (params[k] !== undefined && Number.isFinite(Number(params[k])) ? Number(params[k]) : defaultThreshold(k)),
      defaultThreshold,
      changed: (key) => key in explicit,
      set: (key, v) => navigate(applyChanges(view, mine, { [key]: v })),
      toggle: (key, current, v) => navigate(applyChanges(view, mine, { [key]: (current.includes(v) ? current.filter((x) => x !== v) : [...current, v]).join(",") })),
      toggleLang: (code) => {
        const next = languages.includes(code) ? languages.filter((c) => c !== code) : [...languages, code];
        navigate(applyChanges(view, mine, { lang: next.length === 0 ? "all" : next.join(",") }));
      },
      clear: (keys) => navigate(applyChanges(view, mine, Object.fromEntries(keys.map((k) => [k, null])))),
      // Reset clears the filters, not the view: Coming soon stays Coming soon. On a smart list's page it goes back to the saved list.
      reset: () =>
        smartListView
          ? startTransition(() => {
              setState({ url: viewToUrl(smartListView, mine, scope), defaults: mine });
              router.replace(pathname, { scroll: false });
            })
          : navigate(when === "soon" ? { when: "soon" } : {}),
      anyActive,
      canSaveDefaults,
      views,
      viewSummaries,
      viewFresh,
      smartList: smartListView ? { view: smartListView, edited, visit, endVisit: () => setVisit(null) } : null,
      signedIn,
      hideRatings,
      savedServices,
      compactServices: usesCompactServices(signedIn, savedServices),
      saveAsDefault: () => {
        // The page's pref filters become my defaults, so they leave the URL.
        const rest = Object.fromEntries(Object.entries(view).filter(([k]) => !prefKeys.includes(k)));
        if (signedIn) navigate(rest, effectivePrefs, saveDefaults(effectivePrefs));
        else {
          writePrefs(effectivePrefs);
          navigate(rest, effectivePrefs);
        }
      },
    };
  }, [state, scope, options, total, otherLanguages, pending, pathname, router, setState, signedIn, hideRatings, views, viewSummaries, viewFresh, smartListView, visit, keepReleased]);

  return <FiltersCtx.Provider value={value}>{children}</FiltersCtx.Provider>;
}
