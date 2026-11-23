/**
 * The Now / Coming soon switch, the pure part: what the page's query string becomes when the visitor switches view.
 *
 * Only `when=soon` is ever written (Now = no `when`). Every filter (services, how you watch, genres, language, scores and
 * review-count minimums) is valid in both views and is kept. Only `sort` is checked: it is kept when the target view has that
 * sort (`newest` is the default and never written). Defaults (services, language, review-count minimums) are never copied into
 * the URL.
 */
import { sortsFor, type Scope, type When } from "./movie-filters";

export function switchWhen(url: Record<string, string>, to: When, scope: Scope): Record<string, string> {
  const next: Record<string, string> = { ...url };
  delete next.do; // a pending sign-in action isn't a filter
  delete next.when;
  if (to === "soon") next.when = "soon";
  if (next.sort !== undefined && !sortsFor(scope, to).some((s) => s.key === next.sort && s.key !== "newest")) delete next.sort;
  return next;
}
