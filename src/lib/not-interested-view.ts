/**
 * Discovery grids drop a title the moment it is marked "Not interested" (the server leaves marked titles out of every discovery query, so the
 * grid must agree with it, in the numbers too). Pure helpers, shared by the browse list, the For you carousel and "More like this".
 */

/** The items still shown: everything not marked. */
export function dropMarked<T>(items: readonly T[], isMarked: (item: T) => boolean): T[] {
  return items.filter((it) => !isMarked(it));
}

/**
 * Where the next "Load more" starts. The server pages through a list that no longer contains the titles marked since, so every marked title we
 * already loaded has shifted the rest up by one: skipping `loaded` would jump over that many unseen titles.
 */
export const nextOffset = (loaded: number, markedLoaded: number): number => Math.max(0, loaded - markedLoaded);

/** A count that was true when the page rendered, minus the loaded titles marked since (never below what is shown). */
export const countAfterMarks = (count: number, markedLoaded: number, shown: number): number => Math.max(shown, count - markedLoaded);
