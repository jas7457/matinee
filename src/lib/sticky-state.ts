/**
 * Is a `position: sticky` bar stuck to the top of the screen? A 1px sentinel sits just above the bar in the normal flow; an
 * IntersectionObserver whose root is inset by the bar's `top` (so the safe-area inset counts) reports it. The bar is stuck once the
 * sentinel has scrolled out through the TOP of that area (not when it is merely below the fold).
 */
export function isStuck(entry: { isIntersecting: boolean; top: number; rootTop: number }): boolean {
  return !entry.isIntersecting && entry.top < entry.rootTop;
}
