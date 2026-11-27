/** The review lists' client-safe model (Library "My reviews", profile Reviews tab): serialisable rows, the kind filter and its URLs. No server imports. */
import type { ReviewItem } from "./tv-reviews";
import { REVIEW_KINDS } from "./tv-validation";

export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const REVIEW_FILTERS: { kind: ReviewKind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "movie", label: "Movies" },
  { kind: "tv", label: "TV" },
  { kind: "season", label: "Seasons" },
  { kind: "episode", label: "Episodes" },
];

/** A bad or missing value is "all". */
export function parseReviewKind(v: string | string[] | undefined | null): ReviewKind {
  const s = Array.isArray(v) ? v[0] : v;
  return (REVIEW_KINDS as readonly string[]).includes(s ?? "") ? (s as ReviewKind) : "all";
}

/** A review as it crosses to the browser (`at` as an ISO string; no ids except the TMDB ids the editor needs). */
export type ReviewRowData = Omit<ReviewItem, "at"> & { at: string };
export const toRow = (i: ReviewItem): ReviewRowData => ({ ...i, at: i.at.toISOString() });
