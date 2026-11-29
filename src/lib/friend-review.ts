/**
 * Friends' review notifications: the pure parts (what a bundle says, when a save is news). No I/O, no server imports: the page, the
 * browser and the tests use it. The database side is friend-review-notify.ts.
 */
import { fmtStars } from "./limits";
import type { Visibility } from "./social";

/** What was there before a review was written: the notification step uses it to tell news from an edit. Null = no review text before. */
export type PrevReview = { visibility: Visibility; updatedAt: Date | null };
export type ReviewKindOf = "movie" | "tv" | "season" | "episode";
export type ReviewRefOf = { kind: ReviewKindOf; tmdbId: number; season?: number | null; episode?: number | null };
/** A review was just saved or deleted (`afterWrite` of the write functions). */
export type ReviewWrite = { ref: ReviewRefOf; prev: PrevReview | null };

/** An edit within this long of the last save of the same review is not news. */
export const EDIT_QUIET_MS = 24 * 3_600_000;

/**
 * Is this save worth a bell? Never a private review. A review that is new (no text before, or it was private and now is shared) is; an
 * edit is only when the last save was at least 24 hours ago (a typo fix a minute later isn't).
 */
export function isNewsWorthy(prev: PrevReview | null, now: Visibility, at: Date): boolean {
  if (now === "private") return false;
  if (!prev) return true;
  if (prev.visibility === "private") return true;
  return !prev.updatedAt || at.getTime() - prev.updatedAt.getTime() >= EDIT_QUIET_MS;
}

/** "★★★★½" for whole and half stars, "4.25★" for the quarters in between. */
export function starsText(quarters: number): string {
  if (quarters % 2 === 0) {
    const half = quarters / 2;
    return "★".repeat(Math.floor(half / 2)) + (half % 2 ? "½" : "");
  }
  return `${fmtStars(quarters)}★`;
}

export type NameableEntry = { kind: ReviewKindOf; /** null = the title is no longer in our table (and an old entry has no copy). */ title: string | null; label: string | null };
/** The label a season / episode review adds to the title: "Season 3", "S3 E7" ("Special E2" for season 0); none for a movie or a whole show. Derived from the numbers, nothing stored. */
export function entryLabel(e: { kind: ReviewKindOf; season?: number | null; episode?: number | null }): string | null {
  if (e.kind === "season" && e.season != null) return `Season ${e.season}`;
  if (e.kind === "episode" && e.season != null && e.episode != null) return `${e.season === 0 ? "Special" : `S${e.season}`} E${e.episode}`;
  return null;
}
/** How a review names its title: "Oppenheimer", "The Bear Season 3", "The Bear S3 E7"; without a title: "a movie", "a show", "a season of a show", "an episode of a show". */
export function entryName(e: NameableEntry): string {
  if (e.title === null) return e.kind === "movie" ? "a movie" : e.kind === "tv" ? "a show" : e.kind === "season" ? "a season of a show" : "an episode of a show";
  if (e.kind === "season") return `${e.title}${e.label ? ` ${e.label}` : ""}`;
  if (e.kind === "episode") return `${e.title}${e.label ? ` ${e.label.split(" · ")[0]}` : ""}`;
  return e.title;
}

const MAX_NAMED = 3;
/**
 * The bell's sentence for one day's bundle: `lead` (the people, shown bold) + `rest`.
 * One review: "Sarah" + " reviewed The Bear S3 E7 ★★★★½". Several: "Sarah and 2 others" + " posted reviews: The Bear S3 E7, Oppenheimer, Dune and 2 more".
 * `entries` newest first, `authors` = their display names, the latest author first.
 */
export function friendReviewText(authors: string[], entries: { name: string; rating: number | null }[]): { lead: string; rest: string } {
  const who = authors.length <= 1 ? (authors[0] ?? "A friend") : authors.length === 2 ? `${authors[0]} and ${authors[1]}` : `${authors[0]} and ${authors.length - 1} others`;
  if (entries.length === 1) return { lead: who, rest: ` reviewed ${entries[0].name}${entries[0].rating ? ` ${starsText(entries[0].rating)}` : ""}` };
  const names = entries.slice(0, MAX_NAMED).map((e) => e.name);
  const more = entries.length - names.length;
  const list = more > 0 ? `${names.join(", ")} and ${more} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return { lead: who, rest: authors.length === 1 ? ` posted ${entries.length} reviews: ${list}` : ` posted reviews: ${list}` };
}
