/**
 * The Now / Coming soon switch, the pure part: what the page's query string becomes when the visitor switches view.
 *
 * Only `when=soon` is ever written (Now = no `when`). The switch touches nothing else except the keys that mean something in
 * one view only: `types` and the score filters (`rt`, `pop`, `imdb`) don't exist on Coming soon and are dropped when entering
 * it, and `sort` is kept only when the target view has that sort. Defaults (services, language, review-count minimums) are
 * never copied into the URL.
 */
import { sortsFor, type Scope, type When } from "./movie-filters";

const SOON_ONLY_OFF = ["types", "rt", "pop", "imdb"] as const;

export function switchWhen(url: Record<string, string>, to: When, scope: Scope): Record<string, string> {
  const next: Record<string, string> = { ...url };
  delete next.do; // a pending sign-in action isn't a filter
  delete next.when;
  if (to === "soon") {
    next.when = "soon";
    for (const k of SOON_ONLY_OFF) delete next[k];
  }
  if (next.sort !== undefined && !sortsFor(scope, to).some((s) => s.key === next.sort && s.key !== "newest")) delete next.sort;
  return next;
}
