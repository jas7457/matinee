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
  /** IMDb's episode number in the season; null when missing (such an entry can still match by date or title). Numbers may repeat (combined entries). */
  episode: number | null;
  /** IMDb's title ("Help Wanted/Reef Blower/Tea at the Treedome" for a combined entry), null when missing. */
  title: string | null;
  /** The air date as "YYYY-MM-DD", null when OMDb has none ("N/A") or it can't be read. */
  released: string | null;
  /** IMDb's rating 0–10 (one decimal), null when OMDb says "N/A". */
  rating: number | null;
  /** The episode's IMDb id ("tt…"), null when missing or malformed. */
  imdbId: string | null;
}

/**
 * What one season request came to. `limit` / `key`: stop for the day / the run; `error`: the request failed (network, 5xx, garbage), try
 * later (a run of them ends the sync); `rejected`: OMDb answered HTTP 200 with an error for this season ("Error getting data.", or "True"
 * without episodes): it will probably do so again, so the season is pushed back a day instead of blocking the queue.
 */
export type OmdbSeasonResult =
  | { kind: "ok"; episodes: OmdbEpisode[] }
  | { kind: "not_found" }
  | { kind: "limit" }
  | { kind: "key" }
  | { kind: "rejected"; message: string }
  | { kind: "error"; message: string };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "2022-02-18" or "18 Feb 2022" → "2022-02-18"; "N/A", "", junk, impossible dates → null. */
export function parseOmdbDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const long = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (long && MONTHS.includes(long[2].toLowerCase())) [y, m, d] = [Number(long[3]), MONTHS.indexOf(long[2].toLowerCase()) + 1, Number(long[1])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1850 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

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
    const episodes: OmdbEpisode[] = [];
    for (const raw of b.Episodes) {
      const e = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const n = typeof e.Episode === "string" && /^\d{1,5}$/.test(e.Episode.trim()) ? Number(e.Episode.trim()) : null;
      const title = typeof e.Title === "string" && e.Title.trim() && e.Title.trim() !== "N/A" ? e.Title.trim().slice(0, 300) : null;
      const released = parseOmdbDate(e.Released);
      if (n === null && !title && !released) continue; // junk
      episodes.push({ episode: n, title, released, rating: parseOmdbRating(e.imdbRating), imdbId: isImdbId(e.imdbID) ? e.imdbID : null });
    }
    return { kind: "ok", episodes };
  }
  if (status === 401 || /limit reached/i.test(error)) return /limit/i.test(error) ? { kind: "limit" } : { kind: "key" };
  if (/not found/i.test(error)) return { kind: "not_found" };
  const message = error || `HTTP ${status}`;
  // A well-formed JSON answer on HTTP 200 that says no ("Error getting data.", "True" without episodes) is OMDb's verdict on this season, not a network problem.
  if (status === 200 && (b.Response === "True" || b.Response === "False")) return { kind: "rejected", message: error || "no episodes in the answer" };
  return { kind: "error", message };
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
