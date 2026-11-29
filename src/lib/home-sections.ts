/**
 * Home sections (backlog #2): the optional "For you" carousel above the browse lists (Trending this week, Popular on your services,
 * Because you liked …, Friends are watching). Pure (no I/O), shared by the server and the browser.
 *
 * Choices: `user_settings.home_sections` (signed in) or the `matinee_sections` cookie (signed out) hold the ENABLED keys; none stored = the
 * built-in default = everything on. One set of choices for At home, In theaters and TV. Never in the URL.
 */

export type SectionKey = "trending" | "popular" | "because" | "friends";

export const SECTION_KEYS: readonly SectionKey[] = ["trending", "popular", "because", "friends"];

/** The master switch ("the carousel itself") is stored like a section key. */
export const CAROUSEL_KEY = "carousel";
export type StoredKey = SectionKey | typeof CAROUSEL_KEY;
export const STORED_KEYS: readonly StoredKey[] = [CAROUSEL_KEY, ...SECTION_KEYS];

/** A section needs at least this many titles to be drawn (a tab with fewer hides; no tab left = no carousel). */
export const MIN_TITLES = 3;
/** Titles per tab. */
export const SECTION_LIMIT = 14;

export type SectionInfo = {
  key: SectionKey;
  /** Settings label and the tab / row title. */
  label: string;
  /** One line in Settings. */
  hint: string;
  /** Needs an account (and data of the person's own) to have anything to show. */
  personal: boolean;
};

export const SECTIONS: Record<SectionKey, SectionInfo> = {
  trending: { key: "trending", label: "Trending this week", hint: "What everyone is watching right now, from TMDB’s weekly trending. Only titles you can watch on the page you’re on.", personal: false },
  popular: { key: "popular", label: "Popular on your services", hint: "The most popular titles on the services you picked in Settings (on every service if you picked none).", personal: false },
  because: { key: "because", label: "Because you liked …", hint: "Picks like a title you rated 4★ or more. Appears once you have rated something.", personal: true },
  friends: { key: "friends", label: "Friends are watching", hint: "What your friends watched, are watching or rated lately. Only what their privacy settings share; muted friends are left out.", personal: true },
};

/** What is switched on. */
export type SectionPrefs = { carousel: boolean } & Record<SectionKey, boolean>;

export const ALL_ON: SectionPrefs = { carousel: true, trending: true, popular: true, because: true, friends: true };

const isStored = (k: string): k is StoredKey => (STORED_KEYS as readonly string[]).includes(k);

/** The enabled keys (known ones only, no duplicates, canonical order). */
export function cleanKeys(raw: readonly string[]): StoredKey[] {
  const set = new Set(raw.filter(isStored));
  return STORED_KEYS.filter((k) => set.has(k));
}

/** Stored enabled keys (null / undefined = nothing stored = the built-in default: everything on) → switches. */
export function resolveSections(stored: readonly string[] | null | undefined): SectionPrefs {
  if (!stored) return { ...ALL_ON };
  const on = new Set(cleanKeys(stored));
  return { carousel: on.has(CAROUSEL_KEY), trending: on.has("trending"), popular: on.has("popular"), because: on.has("because"), friends: on.has("friends") };
}

/** Switches → what is stored: null when it equals the built-in default (so the default can change later without a migration). */
export function storedFromPrefs(p: SectionPrefs): StoredKey[] | null {
  const keys = STORED_KEYS.filter((k) => p[k]);
  return keys.length === STORED_KEYS.length ? null : keys;
}

/** The switches that differ between two states. */
export function changedKeys(from: SectionPrefs, to: SectionPrefs): StoredKey[] {
  return STORED_KEYS.filter((k) => from[k] !== to[k]);
}

/**
 * A save failed: put back ONLY the switches this save changed (to what they were before it), on top of the CURRENT state, so anything else
 * flipped meanwhile is kept. (Restoring a whole snapshot would undo unrelated changes.)
 */
export function revertKeys(current: SectionPrefs, before: SectionPrefs, keys: readonly StoredKey[]): SectionPrefs {
  const out = { ...current };
  for (const k of keys) out[k] = before[k];
  return out;
}

/** The sections to look for on a page: carousel on, then each enabled one (personal ones only for a signed-in visitor). */
export function wantedSections(p: SectionPrefs, signedIn: boolean): SectionKey[] {
  if (!p.carousel) return [];
  return SECTION_KEYS.filter((k) => p[k] && (signedIn || !SECTIONS[k].personal));
}

/* ── the signed-out cookie ── */

export const SECTIONS_COOKIE = "matinee_sections";

/** `raw` must already be URL-decoded (Next's cookies() does that). Empty / missing / garbage = nothing stored (built-in default). "-" = everything off. */
export function parseSectionsCookie(raw: string | undefined): StoredKey[] | null {
  if (raw === undefined || raw === "") return null;
  if (raw === "-") return [];
  const keys = cleanKeys(raw.slice(0, 200).split(","));
  return keys.length ? keys : null;
}

export function serializeSectionsCookie(keys: readonly StoredKey[] | null): string {
  return keys === null ? "" : keys.length ? keys.join(",") : "-";
}

/** Browser only: remember the choice for a signed-out visitor (null = back to the default: removes the cookie). */
export function writeSectionsCookie(keys: readonly StoredKey[] | null) {
  const v = serializeSectionsCookie(keys);
  document.cookie = v ? `${SECTIONS_COOKIE}=${encodeURIComponent(v)}; path=/; max-age=31536000; samesite=lax` : `${SECTIONS_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/* ── what the carousel draws ── */

/** One title in a section, already reduced to what a tile draws (movies and shows alike). */
export type SectionItem = {
  key: string;
  media: "movie" | "tv";
  id: number;
  title: string;
  posterPath: string | null;
  /** Release (first air) year, for the quick-actions sheet's header. */
  year?: string | null;
  /** The best score we have (faded ones don't count): kind, "94%" and value. */
  score: { key: "tomatometer" | "popcornmeter" | "imdb"; text: string; value: number } | null;
  /** The line under the title ("Netflix +2", "Sarah ★4.5"). */
  meta: string;
  /** A service logo to draw before `meta`. */
  logo?: { name: string; path: string | null } | null;
  /** Trending rank (1 = most trending). */
  rank?: number;
};

export type SectionData = {
  key: SectionKey;
  /** The tab's label ("Because you liked Dune"). */
  tab: string;
  items: SectionItem[];
};
