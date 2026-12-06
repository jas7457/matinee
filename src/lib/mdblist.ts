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
 * Keep what we already have when MDBList answers blank: a score, count or RT URL is never replaced by null (MDBList sometimes
 * returns an empty `tomatoes` while its data is lagging, which used to wipe good rows). Per field; `fresh` wins when it has a value.
 */
export function mergeRatings(old: Partial<ParsedRatings> | null | undefined, fresh: ParsedRatings): ParsedRatings {
  const out = { ...fresh };
  if (!old) return out;
  for (const k of Object.keys(fresh) as (keyof ParsedRatings)[]) {
    if (fresh[k] === null && old[k] != null) (out as Record<string, unknown>)[k] = old[k];
  }
  return out;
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
