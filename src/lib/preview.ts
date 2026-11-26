/**
 * The hover preview card's shared types and pure helpers (no server imports: the panel in the browser uses them too).
 * Two payloads: `PreviewPublic` (same for everybody, cached) and `PreviewMe` (the viewer: never cached publicly).
 */
import type { WhereGroup } from "./movies-query";

/** The preview host's key for a card: the TMDB id of a movie, or minus the id of a show (see title-key.ts). */
export const previewUrl = (key: number, part: "" | "/me" = "") => (key < 0 ? `/api/show-preview/${-key}${part}` : `/api/movie-preview/${key}${part}`);

/** Same rule as the movie page: digits only (no "1e3", signs or decimals), at most 8 of them, not zero. */
export function parsePreviewId(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d{1,8}$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? n : null;
}

export type RawScore = { value: number | null; count: number | null };

export type PreviewPublic = {
  /** The TMDB id (a show's too: `media` says which kind). */
  id: number;
  /** Absent = a movie. */
  media?: "movie" | "tv";
  /** TV: the meta line bits ("TV-MA", "2022–present", "2 seasons · 19 episodes", "Drama"), replacing year / runtime / certification / genres. */
  meta?: string[];
  /** TV: where the show is in its run ("Season 3 premieres Jan 10, 2027"), the network and the creators. */
  runLine?: string | null;
  network?: string | null;
  creators?: string[];
  /** In our database (scores, where to watch). false = only what TMDB gives (a person page's TMDB-only card). */
  known: boolean;
  title: string;
  year: number | null;
  runtime: number | null;
  certification: string | null;
  genres: string[];
  tagline: string | null;
  overview: string | null;
  backdropPath: string | null;
  posterPath: string | null;
  posterColor: string | null;
  trailerKey: string | null;
  directors: string[];
  cast: string[];
  /** null when we hold no ratings row (unknown movies). Raw: the viewer's review-count minimums are applied in the browser. */
  scores: null | { tomatometer: RawScore; popcornmeter: RawScore; imdb: RawScore; metacritic: RawScore; letterboxd: RawScore };
  where: WhereGroup[];
  /** "Streaming" / "In theaters" / "Coming" / "none": what the Where to watch section says when `where` is empty. */
  status: "streaming" | "theaters" | "coming" | "none";
  /** "In theaters Dec 5" / "On Netflix Dec 12" / "Digital Dec 9" / "Coming Dec 5" for an upcoming movie, else null. */
  arrival: string | null;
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
  signedIn: boolean;
  /** My default services (profile, else cookie): they sort first and are marked "Your service". */
  services: string[];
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

/** "Sarah and 2 friends · avg ★ 4.2" / "Sarah and Tom rated it" / "Sarah wants to watch it" (null: nothing to say). */
export function friendsLine(f: FriendsSummary | null): string | null {
  if (!f) return null;
  const total = f.ratedCount || f.shelvedCount;
  const [a, b] = f.names;
  const who = total === 1 ? a : total === 2 && b ? `${a} and ${b}` : `${a} and ${total - 1} friends`;
  const verb = f.ratedCount ? "rated it" : f.allWant ? (total === 1 ? "wants to watch it" : "want to watch it") : total === 1 ? "has it on a shelf" : "have it on a shelf";
  const text = f.ratedCount ? (f.average !== null ? who : `${who} ${verb}`) : `${who} ${verb}`;
  return f.ratedCount && f.average !== null ? `${text} · avg ★ ${f.average.toFixed(1)}` : text;
}
