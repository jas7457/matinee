/** MDBList client: ratings (with counts) for TMDB movie ids. Server-side only. */

import { isRtPath } from "./outbound-links";

const BASE = "https://api.mdblist.com";

export interface MdbRatingEntry {
  source: string;
  value?: number | null;
  score?: number | null;
  votes?: number | null;
  url?: string | null;
}
export interface MdbItem {
  id?: number;
  imdb_id?: string | null;
  ids?: { tmdb?: number | null; imdb?: string | null } | null;
  tmdbid?: number | null;
  ratings?: MdbRatingEntry[] | null;
  /** e.g. "2026-03-20" */
  released_digital?: string | null;
}

/** Normalised ratings, shaped like the `ratings` table (without ids/timestamps). */
export interface ParsedRatings {
  rtCritic: number | null;
  rtCriticCount: number | null;
  rtAudience: number | null;
  rtAudienceCount: number | null;
  imdbRating: number | null;
  imdbVotes: number | null;
  metacritic: number | null;
  metacriticCount: number | null;
  letterboxd: number | null;
  letterboxdVotes: number | null;
  tmdbScore: number | null;
  tmdbVotes: number | null;
  rtUrl: string | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const int = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : Math.round(n);
};

/**
 * "https://www.rottentomatoes.com/m/jaws" → "/m/jaws". Only an RT page path survives (`isRtPath`): a full URL must be on
 * rottentomatoes.com, and a bare path must be a real "/m/…" / "/tv/…" one ("//evil.com", "mailto:", "/\\evil.com" → null).
 */
export function rtPath(url: string | null | undefined): string | null {
  if (!url) return null;
  let path: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.hostname !== "rottentomatoes.com" && !u.hostname.endsWith(".rottentomatoes.com")) return null;
    path = u.pathname;
  } catch {
    path = url;
  }
  path = path.replace(/\/$/, "");
  return isRtPath(path) ? path : null;
}

export function parseRatings(entries: MdbRatingEntry[] | null | undefined): ParsedRatings {
  const out: ParsedRatings = {
    rtCritic: null, rtCriticCount: null, rtAudience: null, rtAudienceCount: null,
    imdbRating: null, imdbVotes: null, metacritic: null, metacriticCount: null,
    letterboxd: null, letterboxdVotes: null, tmdbScore: null, tmdbVotes: null, rtUrl: null,
  };
  for (const e of entries ?? []) {
    if (!e || typeof e.source !== "string") continue;
    const score = num(e.score); // 0–100 for every source
    const value = num(e.value); // native scale (IMDb 0–10, Letterboxd 0–5, RT %)
    const votes = int(e.votes);
    switch (e.source.toLowerCase()) {
      case "tomatoes":
        out.rtCritic = int(score ?? value);
        out.rtCriticCount = votes;
        out.rtUrl = rtPath(e.url) ?? out.rtUrl;
        break;
      case "popcorn":
        out.rtAudience = int(score ?? value);
        out.rtAudienceCount = votes;
        break;
      case "imdb":
        out.imdbRating = value ?? (score === null ? null : score / 10);
        out.imdbVotes = votes;
        break;
      case "metacritic":
        out.metacritic = int(score ?? value);
        out.metacriticCount = votes;
        break;
      case "letterboxd":
        // MDBList's letterboxd `value` is on a 0–10 scale (e.g. 9.2 for 4.6★); store 0–5 stars.
        out.letterboxd = score !== null ? Math.round(score / 2) / 10 : value === null ? null : value / 2;
        out.letterboxdVotes = votes;
        break;
      case "tmdb":
        out.tmdbScore = int(score ?? value);
        out.tmdbVotes = votes;
        break;
    }
  }
  return out;
}

/**
 * The score sources, each with the fields that belong to its score (a count means nothing without its score). MDBList's data for
 * one source arrives as a unit, so a refresh merges per group, never per field: a stale count must not sit next to a fresh score.
 */
export const RATING_GROUPS = [
  { key: "rt", score: "rtCritic", rest: ["rtCriticCount", "rtUrl"] },
  { key: "aud", score: "rtAudience", rest: ["rtAudienceCount"] },
  { key: "imdb", score: "imdbRating", rest: ["imdbVotes"] },
  { key: "meta", score: "metacritic", rest: ["metacriticCount"] },
  { key: "lb", score: "letterboxd", rest: ["letterboxdVotes"] },
  { key: "tmdb", score: "tmdbScore", rest: ["tmdbVotes"] },
] as const satisfies readonly { key: string; score: keyof ParsedRatings; rest: readonly (keyof ParsedRatings)[] }[];
export type RatingGroupKey = (typeof RATING_GROUPS)[number]["key"];

/** Per group: how many fetches in a row answered without a score, and the day (ISO date) the first of them did. Stored as `blank_runs`. */
export type BlankRuns = Partial<Record<RatingGroupKey, { n: number; since: string }>>;

/** A stored score is replaced by a blank answer only once the blank has lasted this many fetches in a row, or this many days. */
export const BLANK_ACCEPT = { fetches: 3, days: 60 };

/**
 * Titles whose Rotten Tomatoes data at MDBList is known to belong to another film: the RT groups (critic + audience) are ignored
 * for them (stored as blank), and the value is the right RT path to link to (null = no link). Keyed by TMDB id.
 * Zootopia (269149): MDBList points at `/m/zootopia_3` ("Zootopia 3", checked on rottentomatoes.com); the 2016 film is `/m/zootopia`.
 */
export const KNOWN_BAD_RT: Record<"movie" | "show", Record<number, string | null>> = {
  movie: { 269149: "/m/zootopia" },
  show: {},
};

const DAY_MS = 86_400_000;

/**
 * Merge a fresh MDBList answer into what we have, **per source group** (`RATING_GROUPS`): a group whose fresh score is null keeps the
 * stored group as a whole (score, count, URL: MDBList sometimes returns an empty `tomatoes` while its data lags); otherwise the whole
 * fresh group wins, a null count included. A stored score is only cleared by a blank that lasts (`BLANK_ACCEPT`: 3 fetches in a row
 * or more than 60 days since the first), so wrong or removed scores don't stay forever. `blankRuns` is the updated run counter for
 * every group (kept for titles without a stored score too: it drives the retry back-off). A stored 0 is a value.
 */
export function mergeRatings(
  old: Partial<ParsedRatings> | null | undefined,
  fresh: ParsedRatings,
  runs?: BlankRuns | null,
  now: Date = new Date(),
): { ratings: ParsedRatings; blankRuns: BlankRuns } {
  const out: Record<string, unknown> = { ...fresh };
  const blankRuns: BlankRuns = {};
  const day = now.toISOString().slice(0, 10);
  for (const g of RATING_GROUPS) {
    if (fresh[g.score] !== null) continue; // the whole fresh group wins and the blank run ends
    const prev = runs?.[g.key];
    const run = { n: (prev?.n ?? 0) + 1, since: prev?.since ?? day };
    blankRuns[g.key] = run;
    if (old?.[g.score] == null) {
      // Nothing stored to protect: the fresh group is all there is (an RT URL without a score is still a link; keep a stored one over none).
      if (g.key === "rt" && fresh.rtUrl === null && old?.rtUrl != null) out.rtUrl = old.rtUrl;
      continue;
    }
    const lasted = run.n >= BLANK_ACCEPT.fetches || new Date(`${day}T00:00:00Z`).getTime() - new Date(`${run.since}T00:00:00Z`).getTime() > BLANK_ACCEPT.days * DAY_MS;
    if (lasted) continue; // accept the blank: the stored group goes
    for (const k of [g.score, ...g.rest]) out[k] = old[k] ?? null; // keep the stored group
  }
  return { ratings: out as unknown as ParsedRatings, blankRuns };
}

/** Drop the RT groups (critic + audience) of a title whose MDBList RT data is known to be another film's (`KNOWN_BAD_RT`), linking to the right page. */
export function withoutBadRt<T extends Partial<ParsedRatings>>(kind: "movie" | "show", tmdbId: number, r: T): T {
  const fix = KNOWN_BAD_RT[kind][tmdbId];
  if (fix === undefined) return r;
  return { ...r, rtCritic: null, rtCriticCount: null, rtAudience: null, rtAudienceCount: null, rtUrl: fix };
}

export function itemTmdbId(item: MdbItem): number | null {
  return num(item.ids?.tmdb) ?? num(item.tmdbid);
}

export class MdbListRateLimitError extends Error {
  constructor(
    message: string,
    readonly daily: boolean,
  ) {
    super(message);
  }
}

/** Last seen X-RateLimit-Remaining (daily), if reported. */
export const mdbState: { remaining: number | null; requests: number } = { remaining: null, requests: 0 };

async function request(path: string, init?: RequestInit): Promise<Response> {
  const key = process.env.MDBLIST_API_KEY;
  if (!key) throw new Error("MDBLIST_API_KEY is not set");
  const url = `${BASE}${path}${path.includes("?") ? "&" : "?"}apikey=${encodeURIComponent(key)}`;
  for (let attempt = 0; ; attempt++) {
    mdbState.requests++;
    const res = await fetch(url, init);
    const rem = Number(res.headers.get("x-ratelimit-remaining"));
    if (res.headers.get("x-ratelimit-remaining") !== null && Number.isFinite(rem)) mdbState.remaining = rem;
    if (res.status === 429) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      const daily = /daily/i.test(body.error ?? "");
      const wait = Number(res.headers.get("retry-after")) || 10;
      // Daily limit, or a long 5-minute-window wait: give up for this run.
      if (daily || wait > 30 || attempt >= 2) throw new MdbListRateLimitError(body.error ?? "rate limited", daily);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (res.status >= 500 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    return res;
  }
}

/** One batch request (1 API call). Returns raw items; use itemTmdbId to match. `kind: "show"` = TV shows (POST /tmdb/show/, show-level scores). */
export async function fetchBatch(tmdbIds: number[], kind: "movie" | "show" = "movie"): Promise<MdbItem[]> {
  const res = await request(`/tmdb/${kind}/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids: tmdbIds }),
  });
  if (!res.ok) throw new Error(`MDBList batch ${res.status}: ${await res.text().catch(() => "")}`);
  const json = (await res.json()) as MdbItem[] | { movies?: MdbItem[]; shows?: MdbItem[] };
  return Array.isArray(json) ? json : ((kind === "show" ? json.shows : json.movies) ?? []);
}

/** Single-movie fallback (1 API call). Null when MDBList doesn't know it. */
export async function fetchSingle(tmdbId: number, kind: "movie" | "show" = "movie"): Promise<MdbItem | null> {
  const res = await request(`/tmdb/${kind}/${tmdbId}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`MDBList ${res.status} for tmdb ${tmdbId}`);
  return (await res.json()) as MdbItem;
}
