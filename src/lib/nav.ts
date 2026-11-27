/**
 * Site navigation model (pure): Movies, TV and Library are the header's primary tabs (Movies and TV are the two "sides"); a phone's
 * bottom bar is Movies · TV · Search · Library.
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

/**
 * Which tab a URL path belongs to. `/library` and `/lists` (which redirects there) are Library. Pages that belong to no tab (person,
 * profile, settings, …) have none. A list page `/l/<slug>` has none either from the URL alone: it is Library only when the list is
 * mine, which the page knows (it renders `TabOverride`).
 */
export function tabOfPath(pathname: string | null | undefined): Tab | null {
  if (!pathname) return null;
  const seg = pathname.split("?")[0].split("/")[1] ?? "";
  switch (seg) {
    case "":
    case "theaters":
    case "movie":
      return "movies";
    case "tv":
      return "tv";
    case "search":
      return "search";
    case "library":
    case "lists":
      return "library";
    default:
      return null;
  }
}

/** The side to remember after visiting a tab: Movies and TV set it; Search / Library / other pages leave it alone. */
export const sideOfTab = (tab: Tab | null): Side | null => (tab === "movies" || tab === "tv" ? tab : null);

/** Where "home" is for a side: `/` stays the movies home, TV's home is `/tv`. */
export const homeHref = (side: Side | null) => (side === "tv" ? "/tv" : "/");

export type TabLink = { key: Tab; label: string; href: string };

/** Header tabs (from 701px). */
export const PRIMARY_TABS: TabLink[] = [
  { key: "movies", label: "Movies", href: "/" },
  { key: "tv", label: "TV", href: "/tv" },
  { key: "library", label: "Library", href: "/library" },
];

/** Phone bottom bar: Movies · TV · Search · Library. Search opens the search sheet, the rest are links. */
export const BOTTOM_TABS: TabLink[] = [PRIMARY_TABS[0], PRIMARY_TABS[1], { key: "search", label: "Search", href: "/search" }, PRIMARY_TABS[2]];

/** Title-row sections of each side (the current one is the page's H1, the others are links). TV has one section for now. */
export type Section = { key: string; label: string; href: string };
export const SECTIONS: Record<Side, Section[]> = {
  movies: [
    { key: "home", label: "At home", href: "/" },
    { key: "theaters", label: "In theaters", href: "/theaters" },
  ],
  tv: [{ key: "streaming", label: "Streaming", href: "/tv" }],
};
