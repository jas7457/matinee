/**
 * Paging for the sections of the search page (Movies, TV shows, People, Matinee users). Each section starts with 10 rows and has
 * its own "Load more". TMDB answers in pages of 20, so a section keeps what it has fetched and shows it 10 at a time: a click
 * reveals the next 10 we already hold, and only asks the server for another page when fewer than 10 are left. Pure, no I/O.
 */
export const SECTION_SIZE = 10;

export type Pager<T> = {
  /** Everything fetched so far (deduplicated, in the server's order). */
  items: T[];
  /** How many of them are visible. */
  shown: number;
  /** Pages fetched so far (TMDB sections). */
  page: number;
  /** The server has more beyond `items`. */
  more: boolean;
};

export const startPager = <T>(items: T[], more: boolean, size = SECTION_SIZE): Pager<T> => ({ items, shown: Math.min(size, items.length), page: 1, more });

export const visible = <T>(p: Pager<T>): T[] => p.items.slice(0, p.shown);

/** Is there anything more to show: rows we hold but hide, or more on the server? */
export const canLoadMore = <T>(p: Pager<T>): boolean => p.shown < p.items.length || p.more;

/** Does the next "Load more" need the server (we hold fewer than a full step of hidden rows)? */
export const needsFetch = <T>(p: Pager<T>, size = SECTION_SIZE): boolean => p.more && p.items.length - p.shown < size;

/**
 * The pager after a "Load more": `fetched` is the server's next batch (null when none was needed). New rows are appended
 * without duplicates (by `key`), then up to `size` more rows become visible.
 */
export function loadMore<T>(p: Pager<T>, fetched: { items: T[]; hasMore: boolean } | null, key: (t: T) => string | number, size = SECTION_SIZE): Pager<T> {
  let items = p.items;
  if (fetched) {
    const have = new Set(items.map(key));
    items = [...items, ...fetched.items.filter((t) => !have.has(key(t)) && have.add(key(t)))];
  }
  return { items, shown: Math.min(p.shown + size, items.length), page: fetched ? p.page + 1 : p.page, more: fetched ? fetched.hasMore : p.more };
}
