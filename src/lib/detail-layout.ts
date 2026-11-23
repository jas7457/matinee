/** Layout decisions for the movie page that are easier to get right (and test) as plain functions. */

/**
 * Column spans for the facts grid, on a 6-column track (phone: 2 columns, see `factSpans2`), so a short last row is never
 * left with an empty hole beside it: 4 facts are 2 + 2; otherwise full rows of 3, and a leftover of 1 or 2 stretches to fill the row.
 */
export function factSpans(n: number): number[] {
  if (n <= 0) return [];
  if (n === 4) return [3, 3, 3, 3];
  const spans = Array<number>(n).fill(2);
  const rest = n % 3;
  if (rest === 1) spans[n - 1] = 6;
  if (rest === 2) spans[n - 1] = spans[n - 2] = 3;
  return spans;
}

/** Phone (2 columns): an odd last fact spans both. */
export function factSpans2(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (n % 2 === 1 && i === n - 1 ? 2 : 1));
}

/**
 * The hero's meta line, as separate items so the separators can be drawn per item (see `.meta-line`): year, runtime and
 * genres as one item ("Action, Adventure"). Empty bits are dropped, so there is never a stray separator.
 */
export function metaItems({ year, runtime, genres }: { year?: string | null; runtime?: string | null; genres?: readonly string[] }): string[] {
  return [year, runtime, genres?.length ? genres.join(", ") : null].filter((b): b is string => !!b);
}
