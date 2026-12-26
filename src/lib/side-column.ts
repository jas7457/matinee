/**
 * The movie / TV page's right-hand column sticks under the pinned header only when all of it fits on screen below the header (otherwise
 * its bottom would stay cut off for as long as it is stuck, and you could not read it): column height + the header + the gap above
 * (`top-[calc(var(--stick-top)+24px)]`) + the same gap below <= the viewport height. Pure.
 */
export const SIDE_GAP = 24;

export function sideColumnFits({ height, headerBottom, viewportHeight, gap = SIDE_GAP }: { height: number; headerBottom: number; viewportHeight: number; gap?: number }): boolean {
  return height + headerBottom + gap * 2 <= viewportHeight;
}
