/** Drag-to-dismiss rule for bottom sheets: pulled down far enough, or flicked down quickly. Distances in px, time in ms. */
export const DISMISS_DISTANCE = 110;
export const FLICK_MIN_DISTANCE = 30;
export const FLICK_SPEED = 0.6;

export function shouldDismiss(distance: number, elapsedMs: number): boolean {
  if (distance >= DISMISS_DISTANCE) return true;
  if (distance < FLICK_MIN_DISTANCE || elapsedMs <= 0) return false;
  return distance / elapsedMs >= FLICK_SPEED;
}
