/**
 * The hover preview card's shared types and pure helpers (no server imports: the panel in the browser uses them too).
 * Two payloads: `PreviewPublic` (same for everybody, cached) and `PreviewMe` (the viewer: never cached publicly).
 */

/** The preview host's key for a card: the TMDB id of a movie, or minus the id of a show (see title-key.ts). */
export const previewUrl = (key: number, part: "" | "/me" = "", noScores = false) => `${key < 0 ? `/api/show-preview/${-key}${part}` : `/api/movie-preview/${key}${part}`}${noScores ? "?s=0" : ""}`;

/** `?s=0` on the public routes: leave the scores out of the answer (spoiler-free viewers: they never reach the browser). */
export const wantsNoScores = (url: string): boolean => new URL(url).searchParams.get("s") === "0";

/** Same rule as the movie page: digits only (no "1e3", signs or decimals), at most 8 of them, not zero. */
export function parsePreviewId(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d{1,8}$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? n : null;
}

export type RawScore = { value: number | null; count: number | null };

/** What the (small) hover preview shows: backdrop + title, one meta line, the description, one ratings line. Nothing else is sent. */
export type PreviewPublic = {
  /** The TMDB id (a show's too: `media` says which kind). */
  id: number;
  /** Absent = a movie. */
  media?: "movie" | "tv";
  title: string;
  /** Ready-made meta line bits: movie "1999", "2h 19m", "R", "Drama, Thriller"; show "TV-MA", "2022–present", "4 seasons · 38 episodes", "Drama". */
  meta: string[];
  overview: string | null;
  backdropPath: string | null;
  posterPath: string | null;
  posterColor: string | null;
  /** null when we hold no ratings row (unknown movies). Raw: the viewer's review-count minimums are applied in the browser (counts are never printed). */
  scores: null | { tomatometer: RawScore; popcornmeter: RawScore; imdb: RawScore };
};

export type FriendsSummary = {
  /** First names of up to two friends who rated it (most recent first); when none rated it, of those who shelved it. */
  names: string[];
  /** Friends whose rating I may see. */
  ratedCount: number;
  /** In stars (0–5, one decimal), only when at least 2 ratings are visible. */
  average: number | null;
  /** Friends with it on a shelf that I may see (rated or not). */
  shelvedCount: number;
  /** Every visible friend's shelf is Want to watch. */
  allWant: boolean;
};

export type PreviewMe = {
  thresholds: { minCritics: number; minAudience: number; minVotes: number };
  friends: FriendsSummary | null;
};

const firstName = (n: string) => n.trim().split(/\s+/)[0]?.slice(0, 24) || "A friend";

/** Boil the friends-on-title entries (already filtered by each friend's visibility) down to what the panel prints. */
export function summarizeFriends(
  entries: { name: string; status: string | null; rating: number | null }[],
  average: { stars: number; count: number } | null,
): FriendsSummary | null {
  const rated = entries.filter((e) => e.rating !== null);
  const shelved = entries.filter((e) => e.status !== null);
  if (!rated.length && !shelved.length) return null;
  return {
    names: (rated.length ? rated : shelved).slice(0, 2).map((e) => firstName(e.name)),
    ratedCount: rated.length,
    average: average?.stars ?? null,
    shelvedCount: shelved.length,
    allWant: shelved.length > 0 && shelved.every((e) => e.status === "want_to_watch"),
  };
}

/** "Sarah + 2 friends ★4.3" / "Sarah + Tom ★4.3" / "Sarah rated it" / "Sarah wants to watch" (null: nothing to say). */
export function friendsLine(f: FriendsSummary | null): string | null {
  if (!f) return null;
  const total = f.ratedCount || f.shelvedCount;
  const [a, b] = f.names;
  const who = total === 1 ? a : total === 2 && b ? `${a} + ${b}` : `${a} + ${total - 1} friends`;
  if (f.ratedCount) return f.average !== null ? `${who} ★${f.average.toFixed(1)}` : `${who} rated it`;
  if (f.allWant) return `${who} ${total === 1 ? "wants" : "want"} to watch`;
  return `${who} ${total === 1 ? "has" : "have"} it shelved`;
}
