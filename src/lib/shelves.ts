/** The shelves a title can be on (no server or DB imports: used by the browser too). */
export const SHELVES = ["want_to_watch", "watching", "watched"] as const;
export type Shelf = (typeof SHELVES)[number];

export const SHELF_LABEL: Record<Shelf, string> = {
  want_to_watch: "Want to watch",
  watching: "Watching",
  watched: "Watched",
};

/** URL slugs of the library tabs. */
export const SHELF_SLUG: Record<Shelf, string> = { want_to_watch: "want", watching: "watching", watched: "watched" };
export const shelfFromSlug = (s: string | undefined): Shelf => SHELVES.find((x) => SHELF_SLUG[x] === s) ?? "want_to_watch";
