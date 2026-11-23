/** Picking a movie's trailer from TMDB's videos list, and building the embed URL. Pure (no I/O). */

export type TmdbVideo = { key: string; site: string; type: string; official?: boolean; published_at?: string };

/** YouTube ids are 11 chars of [A-Za-z0-9_-]; be lenient on length but strict on characters (they end up in a URL). */
export const isYoutubeKey = (k: unknown): k is string => typeof k === "string" && /^[\w-]{6,20}$/.test(k);

/** Official Trailer > any Trailer > Teaser, YouTube only. Null when none. */
export function pickTrailerKey(videos: TmdbVideo[] | undefined | null): string | null {
  const yt = (videos ?? []).filter((v) => v.site === "YouTube" && isYoutubeKey(v.key));
  const v = yt.find((x) => x.type === "Trailer" && x.official) ?? yt.find((x) => x.type === "Trailer") ?? yt.find((x) => x.type === "Teaser");
  return v?.key ?? null;
}

/** Privacy-enhanced embed (no cookies until played), autoplaying when opened. */
export const embedUrl = (key: string) => `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
export const watchUrl = (key: string) => `https://www.youtube.com/watch?v=${key}`;
