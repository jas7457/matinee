/** Input limits and rating formatting, with no dependencies (the browser uses them too). */
export const LIMITS = { review: 5000, displayName: 50, rawText: 20_000 } as const;

/** "4.25" for 17 quarters; whole and half stars without trailing zeros: 4, 4.5. */
export const fmtStars = (q: number) => String(q / 4);
