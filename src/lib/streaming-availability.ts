/**
 * Streaming Availability API (Movie of the Night) v4 client. Server-side only.
 * Free plan: 1,000 calls per MONTH, so every response's quota headers are tracked in `saState`.
 */
import type { SaStreamingOption } from "./watch-links";

const BASE = "https://api.movieofthenight.com/v4";

export interface SaQuota {
  granted: number;
  used: number;
  /** ISO date the quota resets, e.g. "2026-12-01T00:00:00Z". */
  reset: string;
}

export interface SaShow {
  /** "movie/1595124" */
  tmdbId?: string;
  streamingOptions?: { us?: SaStreamingOption[] } | null;
}

export interface SaPage {
  shows: SaShow[];
  hasMore: boolean;
  nextCursor?: string | null;
}

export class SaError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
/** HTTP 429: out of quota (or too fast). Stop calling. */
export class SaRateLimitError extends SaError {}

/** Latest quota seen in response headers, and how many requests this process made. */
export const saState: { quota: SaQuota | null; requests: number } = { quota: null, requests: 0 };

export function saConfigured(): boolean {
  return !!process.env.STREAMING_AVAILABILITY_API_KEY;
}

function readQuota(h: Headers) {
  const granted = Number(h.get("x-quota-granted"));
  const used = Number(h.get("x-quota-used"));
  const reset = h.get("x-quota-reset");
  if (Number.isFinite(granted) && Number.isFinite(used) && h.get("x-quota-used") !== null && reset) {
    // Parallel requests can finish out of order: never let `used` go backwards within a period.
    const prev = saState.quota;
    saState.quota = { granted, used: prev && prev.reset === reset ? Math.max(prev.used, used) : used, reset };
  }
}

async function get(path: string, params: Record<string, string | number | undefined>): Promise<Response> {
  const key = process.env.STREAMING_AVAILABILITY_API_KEY;
  if (!key) throw new Error("STREAMING_AVAILABILITY_API_KEY is not set");
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  saState.requests++;
  const res = await fetch(url, { headers: { "X-API-Key": key }, signal: AbortSignal.timeout(20_000) });
  readQuota(res.headers);
  if (res.status === 429) throw new SaRateLimitError("Streaming Availability quota exhausted (429)", 429);
  return res;
}

/** One movie's streaming options in the US (1 call). null when the API doesn't know the movie (404 is free). */
export async function getMovieLinks(tmdbId: number): Promise<SaShow | null> {
  const res = await get(`/shows/movie/${tmdbId}`, { country: "us" });
  if (res.status === 404) return null;
  if (!res.ok) throw new SaError(`Streaming Availability ${res.status} for movie ${tmdbId}`, res.status);
  return (await res.json()) as SaShow;
}

/**
 * One page (20 shows) of movies in a catalog (or several, comma separated: a show in ANY of them), each with all its US
 * streaming options (1 call). Optionally one release-year window, ordered by release date or popularity.
 */
export async function searchCatalog(
  catalogs: string,
  opts: { yearMin: number; yearMax?: number; orderBy?: string; cursor?: string | null },
): Promise<SaPage> {
  const res = await get("/shows/search/filters", {
    country: "us",
    catalogs,
    show_type: "movie",
    year_min: opts.yearMin,
    year_max: opts.yearMax,
    order_by: opts.orderBy ?? "release_date",
    order_direction: "desc",
    cursor: opts.cursor ?? undefined,
  });
  if (!res.ok) throw new SaError(`Streaming Availability ${res.status} for catalogs ${catalogs}`, res.status);
  const body = (await res.json()) as Partial<SaPage>;
  return { shows: body.shows ?? [], hasMore: !!body.hasMore, nextCursor: body.nextCursor ?? null };
}

/** One row of the `changes` feed. `timestamp` is unix seconds. */
export interface SaChange {
  changeType?: string;
  itemType?: string;
  showId?: string;
  showType?: string;
  service?: { id: string; name?: string };
  /** subscription | free | rent | buy | addon */
  streamingOptionType?: string;
  addon?: { id: string; name?: string } | null;
  season?: number | null;
  timestamp?: number;
}

export interface SaChangesPage {
  changes: SaChange[];
  /** The shows the changes are about, by `showId` (each has `tmdbId` like "movie/123" or "tv/456"). */
  shows: Record<string, SaShow>;
  hasMore: boolean;
  nextCursor?: string | null;
}

/**
 * One page (25 changes, oldest first) of titles LEAVING the given catalogs (e.g. "netflix,prime.subscription") between two unix times (the API
 * caps the future at 31 days), whole movies or whole series (1 call).
 */
export async function getExpiringChanges(
  catalogs: string,
  opts: { showType: "movie" | "series"; from: number; to: number; cursor?: string | null },
): Promise<SaChangesPage> {
  const res = await get("/changes", {
    country: "us",
    change_type: "expiring",
    item_type: "show",
    show_type: opts.showType,
    catalogs,
    from: opts.from,
    to: opts.to,
    cursor: opts.cursor ?? undefined,
  });
  if (!res.ok) throw new SaError(`Streaming Availability ${res.status} for changes in ${catalogs}`, res.status);
  const body = (await res.json()) as Partial<SaChangesPage>;
  return { changes: body.changes ?? [], shows: body.shows ?? {}, hasMore: !!body.hasMore, nextCursor: body.nextCursor ?? null };
}

/** "movie/1595124" → 1595124 (null for series or junk). */
export function showTmdbId(show: SaShow): number | null {
  const m = /^movie\/(\d+)$/.exec(show.tmdbId ?? "");
  return m ? Number(m[1]) : null;
}
