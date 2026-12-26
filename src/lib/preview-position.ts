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
  // Level with the top of the card, kept below the pinned header (`minTop`), then pulled up so the bottom stays on screen (`maxTop`), and
  // never above the margin. The panel's CSS max-height (viewport - header - 2 margins) keeps minTop <= maxTop in practice; if a panel
  // is still too tall for both, staying inside the viewport wins over clearing the header.
  const maxTop = viewport.height - margin - panel.height;
  const top = Math.max(margin, Math.min(Math.max(anchor.top, minTop), maxTop));
  return { left: Math.round(left), top: Math.round(top), side };
}
