/** The Library's "Not interested" page: paging arithmetic (pure, so the page and its client list share it and tests cover it). */

/** The Library's "Not interested" page shows this many at a time. */
export const NOT_INTERESTED_PAGE = 30;

/** The last page that exists for `total` titles (1 when there are none). */
export const lastPageOf = (total: number): number => Math.max(1, Math.ceil(total / NOT_INTERESTED_PAGE));

/** `?page=` as a page number: a whole number >= 1, anything else is page 1. (Past the end is handled by redirecting to `lastPageOf(total)`.) */
export function askedPage(raw: string | string[] | undefined): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** How many titles page `page` holds of `total` (before any Undo). */
export const rowsOnPage = (page: number, total: number): number => Math.max(0, Math.min(NOT_INTERESTED_PAGE, total - (page - 1) * NOT_INTERESTED_PAGE));

/**
 * The header count and the "31–60 of 112" label after `removed` Undos on this page. `range` is null when nothing is left on the page.
 * The range is computed from the clamped page (never "61–60 of 12").
 */
export function pagerLabel(page: number, total: number, removed = 0): { count: number; range: string | null } {
  const count = Math.max(0, total - removed);
  const p = Math.min(Math.max(1, page), lastPageOf(total));
  const rows = rowsOnPage(p, total) - removed;
  if (rows <= 0) return { count, range: null };
  const start = (p - 1) * NOT_INTERESTED_PAGE + 1;
  return { count, range: `${start}–${start + rows - 1} of ${count}` };
}
