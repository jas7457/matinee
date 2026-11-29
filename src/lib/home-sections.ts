/**
 * Optional discovery sections above the browse lists (backlog #2). PHASE 1 (design lab): only the shapes the lab renders; the real
 * settings, defaults and queries come once the owner has picked a layout. Client-safe (no server imports).
 */

export type SectionKey = "trending" | "popular" | "because" | "friends";

export const SECTION_KEYS: SectionKey[] = ["trending", "popular", "because", "friends"];

export type SectionInfo = {
  key: SectionKey;
  /** Settings label and the row's title. */
  label: string;
  /** One line in Settings. */
  hint: string;
  /** Needs an account (and data of the person's own) to have anything to show. */
  personal: boolean;
};

export const SECTIONS: Record<SectionKey, SectionInfo> = {
  trending: { key: "trending", label: "Trending this week", hint: "What everyone is watching right now, from TMDB’s weekly trending. Only titles you can watch on this page.", personal: false },
  popular: { key: "popular", label: "Popular on your services", hint: "The most popular titles on the services you picked in Settings (all services if you picked none).", personal: false },
  because: { key: "because", label: "Because you liked …", hint: "Picks similar to a title you rated 4★ or more. Appears once you have rated something.", personal: true },
  friends: { key: "friends", label: "Friends are watching", hint: "What your friends added, watched or rated lately. Only what their privacy settings share; muted friends are left out.", personal: true },
};

/** One title in a section, already reduced to what a compact card draws (movies and shows alike). */
export type SectionItem = {
  key: string;
  media: "movie" | "tv";
  id: number;
  title: string;
  posterPath: string | null;
  /** The best score we have: "94%" with its icon kind, or null. */
  score: { key: "tomatometer" | "popcornmeter" | "imdb"; text: string; value: number } | null;
  /** The line under the title ("Netflix", "Sarah ★4.5"). */
  meta: string;
  /** A service logo to draw before `meta`. */
  logo?: { name: string; path: string | null } | null;
  /** Trending rank (1 = most trending). */
  rank?: number;
};

export type SectionData = {
  key: SectionKey;
  /** Overrides the label ("Because you liked Dune: Part Two"). */
  title?: string;
  /** Short tab label for the single-carousel layout. */
  tab?: string;
  note?: string;
  items: SectionItem[];
};

/** Lab-only: `?lab=sections-a|sections-b`, and `&labuser=out` for the signed-out picture (non-personal sections only). */
export type LabSections = { layout: "a" | "b"; signedOut: boolean };

export function parseLabSections(raw: Record<string, string | string[] | undefined>): LabSections | null {
  const v = (k: string) => (Array.isArray(raw[k]) ? raw[k]![0] : raw[k]);
  const lab = v("lab");
  const layout = lab === "sections-a" ? "a" : lab === "sections-b" ? "b" : null;
  return layout ? { layout, signedOut: v("labuser") === "out" } : null;
}
