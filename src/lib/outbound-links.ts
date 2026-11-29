/**
 * Outbound links to other sites (score links, Letterboxd). Their inputs come from MDBList / TMDB, so they are never trusted into an href:
 * each id / path is matched against a strict pattern, built with `new URL(path, base)`, and the result must still be on the expected host
 * over https. Anything else yields null and the caller renders plain text (no link).
 */
const RT_ORIGIN = "https://www.rottentomatoes.com";
const IMDB_ORIGIN = "https://www.imdb.com";
const LETTERBOXD_ORIGIN = "https://letterboxd.com";

/** An RT page path as MDBList gives it: "/m/jaws", "/tv/severance", "/tv/severance/s02". */
export const RT_PATH = /^\/(m|tv)\/[\w-]+(\/[\w-]+)*$/;
/** An IMDb title id. */
export const IMDB_ID = /^tt\d{5,12}$/;

export const isRtPath = (v: unknown): v is string => typeof v === "string" && RT_PATH.test(v);
export const isImdbId = (v: unknown): v is string => typeof v === "string" && IMDB_ID.test(v);

function onHost(path: string, origin: string): string | null {
  try {
    const u = new URL(path, origin);
    return u.origin === origin && u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function rottenTomatoesUrl(rtPath: string | null | undefined): string | null {
  return isRtPath(rtPath) ? onHost(rtPath, RT_ORIGIN) : null;
}
export function imdbTitleUrl(imdbId: string | null | undefined): string | null {
  return isImdbId(imdbId) ? onHost(`/title/${imdbId}/`, IMDB_ORIGIN) : null;
}
export function letterboxdUrl(imdbId: string | null | undefined): string | null {
  return isImdbId(imdbId) ? onHost(`/imdb/${imdbId}/`, LETTERBOXD_ORIGIN) : null;
}
