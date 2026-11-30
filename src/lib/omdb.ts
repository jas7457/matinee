/**
 * OMDb client (https://www.omdbapi.com): IMDb's per-episode ratings, one request per season. Server-side only, and only the GitHub Actions
 * sync calls it (src/sync/omdb.ts): the site never does, so the key is not needed on Vercel. OMDb's data is CC BY-NC 4.0 (credited on /credits).
 *
 * `GET /?apikey=KEY&i=<imdb id of the show>&Season=<n>` answers
 *   { "Title": "Severance", "Season": "1", "totalSeasons": "2",
 *     "Episodes": [{ "Title": "…", "Released": "2022-02-18", "Episode": "1", "imdbRating": "8.7" | "N/A", "imdbID": "tt11280794" }, …], "Response": "True" }
 * or { "Response": "False", "Error": "Series or season not found!" }; a spent daily allowance is HTTP 401 { "Error": "Request limit reached!" }.
 */
import { isImdbId } from "./outbound-links";

const BASE = "https://www.omdbapi.com/";

export interface OmdbEpisode {
  episode: number;
  /** IMDb's rating 0–10 (one decimal), null when OMDb says "N/A". */
  rating: number | null;
  /** The episode's IMDb id ("tt…"), null when missing or malformed. */
  imdbId: string | null;
}

/** What one season request came to. `limit` / `key`: stop for the day / the run; `error`: this season failed (network, 5xx, garbage), try later. */
export type OmdbSeasonResult =
  | { kind: "ok"; episodes: OmdbEpisode[] }
  | { kind: "not_found" }
  | { kind: "limit" }
  | { kind: "key" }
  | { kind: "error"; message: string };

/** "8.7" → 8.7; "N/A", "", "0", "11", "abc" → null (a real IMDb rating is 1.0–10.0). */
export function parseOmdbRating(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!/^\d{1,2}(\.\d)?$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 10 ? n : null;
}

/** The body OMDb answered (parsed JSON; `status` = HTTP status) → what it means. Pure. */
export function parseOmdbSeason(status: number, body: unknown): OmdbSeasonResult {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const error = typeof b.Error === "string" ? b.Error : "";
  if (b.Response === "True" && Array.isArray(b.Episodes)) {
    const seen = new Set<number>();
    const episodes: OmdbEpisode[] = [];
    for (const raw of b.Episodes) {
      const e = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const n = typeof e.Episode === "string" && /^\d{1,5}$/.test(e.Episode.trim()) ? Number(e.Episode.trim()) : null;
      if (n === null || seen.has(n)) continue;
      seen.add(n);
      episodes.push({ episode: n, rating: parseOmdbRating(e.imdbRating), imdbId: isImdbId(e.imdbID) ? e.imdbID : null });
    }
    return { kind: "ok", episodes };
  }
  if (status === 401 || /limit reached/i.test(error)) return /limit/i.test(error) ? { kind: "limit" } : { kind: "key" };
  if (/not found/i.test(error)) return { kind: "not_found" };
  return { kind: "error", message: error || `HTTP ${status}` };
}

/** One request: every episode of a season of the show with this IMDb id. Never throws. */
export async function fetchOmdbSeason(imdbId: string, season: number, apiKey: string, fetchFn: typeof fetch = fetch): Promise<OmdbSeasonResult> {
  if (!isImdbId(imdbId) || !Number.isInteger(season) || season < 1) return { kind: "not_found" };
  try {
    const res = await fetchFn(`${BASE}?${new URLSearchParams({ apikey: apiKey, i: imdbId, Season: String(season) })}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    const body = await res.json().catch(() => null);
    return parseOmdbSeason(res.status, body);
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : String(err) };
  }
}
