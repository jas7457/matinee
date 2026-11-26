/**
 * Site navigation model (pure): two sides, Movies and TV, as the primary tabs; Search and Library as extra tabs on a phone's
 * bottom bar. Every function takes `tv` (is the TV side switched on, see `features.ts`) so the flag's effect is testable.
 */

export type Side = "movies" | "tv";
export type Tab = Side | "search" | "library";

/** Remembers which side you were last on (the wordmark and the TV tab respect it). Never holds settings or filters. */
export const SIDE_COOKIE = "matinee_side";
const SIDE_MAX_AGE = 60 * 60 * 24 * 365;

export const parseSide = (v: unknown): Side | null => (v === "movies" || v === "tv" ? v : null);

/** The side stored in a `Cookie` header / `document.cookie` string, or null. */
export function readSide(cookies: string): Side | null {
  for (const part of cookies.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === SIDE_COOKIE) return parseSide(part.slice(i + 1).trim());
  }
  return null;
}

/** `document.cookie = …` value that remembers a side for a year. */
export const sideCookie = (side: Side) => `${SIDE_COOKIE}=${side}; Path=/; Max-Age=${SIDE_MAX_AGE}; SameSite=Lax`;

/** Which tab a URL path belongs to. Pages that belong to neither side (person, profile, lists, settings, …) have no current tab. */
export function tabOfPath(pathname: string | null | undefined, tv = true): Tab | null {
  if (!pathname) return null;
  const seg = pathname.split("?")[0].split("/")[1] ?? "";
  switch (seg) {
    case "":
    case "theaters":
    case "movie":
      return "movies";
    case "tv":
      return tv ? "tv" : null;
    case "search":
      return "search";
    case "library":
      return "library";
    default:
      return null;
  }
}

/** The side to remember after visiting a tab: Movies and TV set it; Search / Library / other pages leave it alone. */
export const sideOfTab = (tab: Tab | null): Side | null => (tab === "movies" || tab === "tv" ? tab : null);

/** Where "home" is for a side: `/` stays the movies home, TV's home is `/tv`. Without the TV side everything is movies. */
export const homeHref = (side: Side | null, tv: boolean) => (tv && side === "tv" ? "/tv" : "/");

export type TabLink = { key: Tab; label: string; href: string };

/** Header tabs (from 701px). Without TV there is only "Movies", so the header shows no tabs at all. */
export function primaryTabs(tv: boolean): TabLink[] {
  return tv ? [{ key: "movies", label: "Movies", href: "/" }, { key: "tv", label: "TV", href: "/tv" }] : [{ key: "movies", label: "Movies", href: "/" }];
}
export const showPrimaryNav = (tv: boolean) => primaryTabs(tv).length > 1;

/** Phone bottom bar: Movies · TV · Search · Library (TV only when switched on). Search opens the search sheet, the rest are links. */
export function bottomTabs(tv: boolean): TabLink[] {
  return [...primaryTabs(tv), { key: "search", label: "Search", href: "/search" }, { key: "library", label: "Library", href: "/library" }];
}

/** Title-row sections of each side (the current one is the page's H1, the others are links). TV has one section for now. */
export type Section = { key: string; label: string; href: string };
export const SECTIONS: Record<Side, Section[]> = {
  movies: [
    { key: "home", label: "At home", href: "/" },
    { key: "theaters", label: "In theaters", href: "/theaters" },
  ],
  tv: [{ key: "streaming", label: "Streaming", href: "/tv" }],
};
