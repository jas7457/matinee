/**
 * Client-side key of a title: movies and TV shows have separate TMDB id spaces, so the browser keys a TV show by the NEGATIVE of its id.
 * One `TitlesProvider` can then hold movies and shows side by side (list pages, search). The server never sees keys: they are turned back
 * into `{ tmdbId, mediaType }` before any action is called.
 */
import type { MediaType } from "./validation";

export const titleKey = (media: MediaType | undefined, tmdbId: number): number => (media === "tv" ? -tmdbId : tmdbId);
export const fromTitleKey = (key: number): { tmdbId: number; mediaType: MediaType } => (key < 0 ? { tmdbId: -key, mediaType: "tv" } : { tmdbId: key, mediaType: "movie" });
/** `{ 123: state }` for shows → `{ -123: state }`. */
export const keyStates = <T,>(states: Record<number, T>, media: MediaType): Record<number, T> =>
  media === "tv" ? Object.fromEntries(Object.entries(states).map(([id, v]) => [-Number(id), v])) : states;
