/** The shelves a title can be on (no server or DB imports: used by the browser too). */
export const SHELVES = ["want_to_watch", "watching", "watched", "stopped"] as const;
export type Shelf = (typeof SHELVES)[number];

export const SHELF_LABEL: Record<Shelf, string> = {
  want_to_watch: "Want to watch",
  watching: "Watching",
  watched: "Watched",
  stopped: "Stopped watching",
};

/** Movies keep three shelves; "Stopped watching" is for TV shows only (you drop a series partway, not a movie). */
export const MOVIE_SHELVES = ["want_to_watch", "watching", "watched"] as const satisfies readonly Shelf[];
export const shelvesFor = (media: "movie" | "tv"): readonly Shelf[] => (media === "tv" ? SHELVES : MOVIE_SHELVES);
export const isShelfFor = (media: "movie" | "tv", s: Shelf): boolean => shelvesFor(media).includes(s);

/** URL slugs of the library tabs. */
export const SHELF_SLUG: Record<Shelf, string> = { want_to_watch: "want", watching: "watching", watched: "watched", stopped: "stopped" };
export const shelfFromSlug = (s: string | undefined, media: "movie" | "tv" = "movie"): Shelf => shelvesFor(media).find((x) => SHELF_SLUG[x] === s) ?? "want_to_watch";
