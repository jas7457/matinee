/**
 * Saved views, the pure part (no I/O; the browser and the server share it): which filter keys a page has, the canonical form of
 * a set of filter params, "does the page match this view?", and the URL that makes a page show exactly a view on top of the
 * visitor's defaults.
 *
 * A view stores the EFFECTIVE params at save time (the URL on top of my defaults), canonicalized: parsed with `parseFilters`
 * (so unknown keys, bad values and keys the page doesn't have are dropped) and written back in one fixed shape. The pref keys
 * (language and the three review-count minimums) are always written out, so a view keeps meaning the same thing if the
 * visitor's defaults change later.
 */
import { z } from "zod";
import { applyChanges, effectiveParams } from "./defaults";
import { FILTER_KEYS, parseFilters, WATCH_TYPES, type Scope } from "./movie-filters";
import { parseShowFilters, type ShowFilters } from "./show-filters";
import type { Prefs } from "./prefs";
import { LIST_LIMITS, listVisibility } from "./list-validation";
import { LIMITS } from "./limits";
import { cleanLine, handleRef } from "./validation";

/** The pages smart lists live on: At Home and In Theaters (movies), and Streaming (TV). */
export const VIEW_SCOPES = ["home", "theaters", "tv"] as const;
export type ViewScope = (typeof VIEW_SCOPES)[number];
export const MAX_VIEWS_PER_SCOPE = 20;
/** Pinned smart lists show as pills in their page's filter bar. */
export const MAX_PINNED_PER_SCOPE = 3;
export const MAX_VIEW_NAME = 40;
/** `services=mine` in a view: the services follow Settings (my saved services) instead of being pinned at save time. */
export const SERVICES_MINE = "mine";

/**
 * Filter keys a view can hold, per page. Home has services, "how you watch" and "Released" (years; Now only); Theaters doesn't. `when` is the page's view:
 * a view remembers whether it's for Now or Coming soon (only "soon" is written; no `when` = Now). Every other filter
 * is valid in both views, so a Coming soon view stores them all.
 */
const COMMON_KEYS = ["when", "lang", "len", "genres", "rt", "pop", "imdb", "critics", "audience", "votes", "sort"] as const;
export const VIEW_KEYS: Record<ViewScope, readonly string[]> = {
  home: ["services", "types", "released", ...COMMON_KEYS],
  theaters: COMMON_KEYS,
  // TV: "released" is the first-air year (Now only); "status" is Returning / Ended.
  tv: ["services", "types", "released", "status", ...COMMON_KEYS],
};

const SERVICE_KEY = /^[a-z0-9][a-z0-9_-]{0,60}$/;
const csvSorted = (xs: readonly (string | number)[]) => [...new Set(xs.map(String))].sort().join(",");

/** The canonical params of a page's filters: only valid keys for `scope`, normalized values, "off" filters left out. */
export function canonicalParams(raw: Record<string, unknown>, scope: ViewScope): Record<string, string> {
  const strings: Record<string, string> = {};
  for (const k of VIEW_KEYS[scope]) {
    const v = raw[k];
    if (typeof v === "string") strings[k] = v.slice(0, 600);
  }
  // "mine" = the services follow Settings; it is kept as is and never reaches the query (`resolveViewParams` swaps it for the real services).
  const mine = strings.services === SERVICES_MINE;
  if (mine) delete strings.services;
  // Service keys that aren't well-formed never reach the query (and never the database).
  if (strings.services !== undefined) strings.services = strings.services.split(",").map((s) => s.trim()).filter((s) => SERVICE_KEY.test(s)).join(",");
  const tv = scope === "tv";
  const f = tv ? parseShowFilters(strings) : parseFilters(strings, scope as Scope);
  const soon = f.when === "soon";
  const out: Record<string, string> = {};
  if (soon) out.when = "soon";
  if (scope !== "theaters") {
    if (mine) out.services = SERVICES_MINE;
    else if (f.services.length) out.services = csvSorted(f.services);
    // TV's Coming soon has no "How you watch".
    const types = WATCH_TYPES.map((t) => t.key).filter((t) => f.types.includes(t));
    if (types.length && !(tv && soon)) out.types = types.join(",");
    // Written out like language: a view keeps its years if my default range changes later (Now only; Coming soon has no Released filter).
    if (!soon) out.released = f.released;
  }
  const status = tv ? (f as ShowFilters).status : [];
  if (status.length === 1) out.status = status[0];
  const genres = [...new Set(f.genres.filter((g) => g > 0 && g < 1_000_000))].sort((a, b) => a - b);
  if (genres.length) out.genres = genres.join(",");
  out.lang = f.languages.length ? csvSorted(f.languages) : "all";
  if (f.maxLen) out.len = String(f.maxLen);
  if (f.minRt) out.rt = String(f.minRt);
  if (f.minPop) out.pop = String(f.minPop);
  if (f.minImdb) out.imdb = String(f.minImdb);
  out.critics = String(f.minCritics);
  out.audience = String(f.minAudience);
  out.votes = String(f.minVotes);
  if (f.sort !== "newest") out.sort = f.sort;
  return out;
}

/** A view's params ready for a query: `services=mine` becomes my saved services (comma list; none saved = any service). */
export function resolveViewParams(viewParams: Record<string, string>, mineServices: string): Record<string, string> {
  if (viewParams.services !== SERVICES_MINE) return viewParams;
  const { services: _mine, ...rest } = viewParams;
  void _mine;
  return mineServices ? { ...rest, services: mineServices } : rest;
}

/**
 * Does the page (its effective params) show exactly this view's filters? `mineServices` = my saved services (comma list), so a view whose
 * services follow Settings compares as the services it means right now.
 */
export function matchesView(current: Record<string, string>, viewParams: Record<string, string>, scope: ViewScope, mineServices = ""): boolean {
  const a = canonicalParams(current, scope);
  const b = canonicalParams(resolveViewParams(viewParams, mineServices), scope);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

/**
 * The page URL's params that, on top of `defaults`, give exactly the view's filters. Every key the page has is set: the view's
 * value, or "off / default" when the view doesn't have it. Values equal to the defaults are left out (defaults never go in the URL).
 * `services=mine` is "whatever my defaults say", so it is left out of the URL too.
 */
export function viewToUrlParams(viewParams: Record<string, string>, defaults: Prefs, scope: ViewScope): Record<string, string> {
  const canon = canonicalParams(viewParams, scope);
  const changes: Record<string, string | null> = {};
  for (const k of VIEW_KEYS[scope]) changes[k] = canon[k] ?? null;
  if (canon.services === SERVICES_MINE) changes.services = defaults.services ?? "";
  return applyChanges({}, defaults, changes);
}

/**
 * A smart list's page (`/v/<id>`) keeps the visit's edits in its URL. The URL is the bare path while the list is shown as saved. Once the
 * filters on screen differ, the URL carries them plus `edit=<day>`: the marker is what says "editing", so a list edited DOWN to the defaults
 * (an empty set of filter params) is still an edit and doesn't snap back to the saved list. Its value is the US day the visit's "New" is
 * measured from (the owner's last look when the page was opened), so the header's "N new" and the cards' chips keep agreeing after the
 * visit has been recorded; "1" = no day (use the last look).
 */
export const EDIT_PARAM = "edit";
/** The URL keys the page reads on `/v/<id>`: the filters, TV's status, Coming soon, and the edit marker. */
export const SMART_LIST_URL_KEYS: readonly string[] = [...FILTER_KEYS, "status", "when", EDIT_PARAM];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What `/v/<id>` shows for its URL: the saved list (bare URL) or the edited filters. `url` = the explicit filter params on top of `defaults`
 * (never the marker); `since` = the day carried by the marker, if any. Any filter key without the marker (an old or hand-made link) counts as editing too.
 */
export function readSmartListUrl(
  query: Record<string, string>,
  viewParams: Record<string, string>,
  defaults: Prefs,
  scope: ViewScope,
): { editing: boolean; url: Record<string, string>; since: string | null } {
  const own = Object.fromEntries(Object.entries(query).filter(([k]) => SMART_LIST_URL_KEYS.includes(k)));
  const editing = Object.keys(own).length > 0;
  if (!editing) return { editing, url: viewToUrlParams(viewParams, defaults, scope), since: null };
  const { [EDIT_PARAM]: marker, ...url } = own;
  return { editing, url, since: marker !== undefined && DAY.test(marker) ? marker : null };
}

/**
 * The URL to go to after a change on a smart list's page. `changed` = the new explicit filter params (defaults already left out). Back
 * to the saved filters → `null` (the bare path); otherwise the filters plus the edit marker (`since`: the visit's day, else "1"), even when
 * `changed` is empty.
 */
export function smartListQuery(changed: Record<string, string>, viewParams: Record<string, string>, defaults: Prefs, scope: ViewScope, since: string | null = null): Record<string, string> | null {
  if (matchesView(effectiveParams(defaults, changed), viewParams, scope, defaults.services ?? "")) return null;
  return { ...changed, [EDIT_PARAM]: since && DAY.test(since) ? since : "1" };
}

/* ───────── input validation (server actions) ───────── */

export const viewName = z
  .string()
  .max(1000)
  .transform(cleanLine)
  .pipe(z.string().min(1, "Give the view a name").max(MAX_VIEW_NAME, `At most ${MAX_VIEW_NAME} characters`));
export const viewScope = z.enum(VIEW_SCOPES);
export const viewId = z.string().uuid();
/** Raw params from the client: any string map; canonicalParams() keeps only what's valid for the scope. */
export const rawViewParams = z.record(z.string().max(100), z.string().max(2000)).refine((o) => Object.keys(o).length <= 60, "Too many parameters");

export const saveViewInput = z.object({ scope: viewScope, name: viewName, params: rawViewParams, replace: z.boolean().optional() });
export const renameViewInput = z.object({ id: viewId, name: viewName });
export const updateViewInput = z.object({ id: viewId, params: rawViewParams });
export const deleteViewInput = z.object({ id: viewId });
export const moveViewInput = z.object({ id: viewId, direction: z.enum(["up", "down"]) });
export const pinViewInput = z.object({ id: viewId, pinned: z.boolean() });
export const seenViewInput = z.object({ id: viewId });
/** Sharing: who can open a smart list (the five choices of a list's visibility). */
export const visibilityViewInput = z.object({ id: viewId, visibility: listVisibility });
/** The owner invites friends (by @handle) to a "Specific friends" smart list. */
export const inviteViewInput = z.object({ id: viewId, handles: z.array(handleRef).min(1).max(LIST_LIMITS.inviteBatch).transform((a) => [...new Set(a)]) });
export const uninviteViewInput = z.object({ id: viewId, handle: handleRef });
/** The invite picker: a page of the owner's friends, optionally searched by part of a name or @handle. */
export const inviteViewCandidatesInput = z.object({
  id: viewId,
  q: z.string().max(LIMITS.rawText).transform(cleanLine).pipe(z.string().max(60)).optional().transform((x) => x || undefined),
  offset: z.number().int().min(0).max(5000).default(0),
});
