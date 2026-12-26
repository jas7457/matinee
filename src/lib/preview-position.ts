/** Where the hover preview panel goes: beside the card (right side, flipped to the left near the viewport edge), clamped vertically. Pure. */
export type Box = { left: number; top: number; right: number; bottom: number };

export type Placement = { left: number; top: number; side: "right" | "left" };

export const PREVIEW_WIDTH = 290;

export function placePreview({
  anchor,
  panel,
  viewport,
  gap = 12,
  margin = 12,
  minTop = margin,
}: {
  anchor: Box;
  panel: { width: number; height: number };
  viewport: { width: number; height: number };
  gap?: number;
  margin?: number;
  /** The highest the panel may go (below the pinned header); defaults to the margin. */
  minTop?: number;
}): Placement {
  const roomRight = viewport.width - margin - (anchor.right + gap);
  const roomLeft = anchor.left - gap - margin;
  // Right is the default; flip when it doesn't fit and the left side has more room.
  const side: "right" | "left" = roomRight >= panel.width || roomRight >= roomLeft ? "right" : "left";
  const rawLeft = side === "right" ? anchor.right + gap : anchor.left - gap - panel.width;
  const left = Math.min(Math.max(margin, rawLeft), Math.max(margin, viewport.width - margin - panel.width));
  // Level with the top of the card, pulled up (or down) to stay on screen (and under the pinned header, `minTop`); a panel taller than the screen sticks to the top.
  const maxTop = viewport.height - margin - panel.height;
  const top = Math.max(minTop, Math.min(anchor.top, maxTop));
  return { left: Math.round(left), top: Math.round(top), side };
}
