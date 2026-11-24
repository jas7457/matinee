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
import { applyChanges } from "./defaults";
import { formatReleased, parseFilters, WATCH_TYPES, type Scope } from "./movie-filters";
import type { Prefs } from "./prefs";
import { cleanLine } from "./validation";

export const VIEW_SCOPES = ["home", "theaters"] as const;
export const MAX_VIEWS_PER_SCOPE = 20;
export const MAX_VIEW_NAME = 40;

/**
 * Filter keys a view can hold, per page. Home has services, "how you watch" and "Released" (years; Now only); Theaters doesn't. `when` is the page's view:
 * a view remembers whether it's for Now or Coming soon (only "soon" is written; no `when` = Now). Every other filter
 * is valid in both views, so a Coming soon view stores them all.
 */
const COMMON_KEYS = ["when", "lang", "len", "genres", "rt", "pop", "imdb", "critics", "audience", "votes", "sort"] as const;
export const VIEW_KEYS: Record<Scope, readonly string[]> = {
  home: ["services", "types", "released", ...COMMON_KEYS],
  theaters: COMMON_KEYS,
};

const SERVICE_KEY = /^[a-z0-9][a-z0-9_-]{0,60}$/;
const csvSorted = (xs: readonly (string | number)[]) => [...new Set(xs.map(String))].sort().join(",");

/** The canonical params of a page's filters: only valid keys for `scope`, normalized values, "off" filters left out. */
export function canonicalParams(raw: Record<string, unknown>, scope: Scope): Record<string, string> {
  const strings: Record<string, string> = {};
  for (const k of VIEW_KEYS[scope]) {
    const v = raw[k];
    if (typeof v === "string") strings[k] = v.slice(0, 600);
  }
  // Service keys that aren't well-formed never reach the query (and never the database).
  if (strings.services !== undefined) strings.services = strings.services.split(",").map((s) => s.trim()).filter((s) => SERVICE_KEY.test(s)).join(",");
  const f = parseFilters(strings, scope);
  const soon = f.when === "soon";
  const out: Record<string, string> = {};
  if (soon) out.when = "soon";
  if (scope === "home") {
    if (f.services.length) out.services = csvSorted(f.services);
    const types = WATCH_TYPES.map((t) => t.key).filter((t) => f.types.includes(t));
    if (types.length) out.types = types.join(",");
    // Written out like language: a view keeps its years if my default range changes later (Now only; Coming soon has no Released filter).
    if (!soon) out.released = formatReleased({ from: f.releasedFrom, to: f.releasedTo });
  }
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

/** Does the page (its effective params) show exactly this view's filters? */
export function matchesView(current: Record<string, string>, viewParams: Record<string, string>, scope: Scope): boolean {
  const a = canonicalParams(current, scope);
  const b = canonicalParams(viewParams, scope);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

/**
 * The page URL's params that, on top of `defaults`, give exactly the view's filters. Every key the page has is set: the view's
 * value, or "off / default" when the view doesn't have it. Values equal to the defaults are left out (defaults never go in the URL).
 */
export function viewToUrlParams(viewParams: Record<string, string>, defaults: Prefs, scope: Scope): Record<string, string> {
  const canon = canonicalParams(viewParams, scope);
  const changes: Record<string, string | null> = {};
  for (const k of VIEW_KEYS[scope]) changes[k] = canon[k] ?? null;
  return applyChanges({}, defaults, changes);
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
