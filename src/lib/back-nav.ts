/**
 * The installed app (home-screen PWA on iPhone / iPad) has no browser back button and no edge-swipe back, so detail pages get a ‹ Back
 * button in the header (only in standalone mode; see components/nav/back-button.tsx). Pure helpers here.
 */

/** Tab roots: you switch between these with the tabs, so they get no Back. */
const ROOTS = new Set(["/", "/theaters", "/tv", "/library", "/search"]);

export function showsBack(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return !ROOTS.has(p);
}

/** Where Back goes when there's no in-app history (opened from a notification or a shared link): the page's natural parent. */
export function fallbackFor(pathname: string): string {
  if (/^\/tv\/\d+/.test(pathname)) return "/tv";
  if (/^\/(l|lists)\//.test(pathname)) return "/library#lists";
  if (/^\/(notifications|settings|friends)(\/|$)/.test(pathname) || pathname.startsWith("/library/")) return "/library";
  return "/";
}
