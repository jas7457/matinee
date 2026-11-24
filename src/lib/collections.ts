/**
 * Movie series (TMDB collections): parsing, release order, "Part N", "You've seen 1 of 3", new-part detection. Pure, shared by the
 * sync (src/sync/collections.ts), the movie page and the notification step.
 */
import type { CollectionPart } from "../db/schema";
import { addDays, fmtShort } from "./format";

export type { CollectionPart };

/** A new part only counts as "just out" when its release date is within this many days of today (older ones are never announced). */
export const NEW_PART_WINDOW_DAYS = 30;

type RawPart = { id?: unknown; title?: unknown; release_date?: unknown; poster_path?: unknown; adult?: unknown };
export type RawCollection = { id?: unknown; name?: unknown; poster_path?: unknown; backdrop_path?: unknown; parts?: unknown };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** TMDB's `/collection/{id}` as our compact form. Junk entries (no id / title, adult) are dropped; null when it isn't a usable collection. */
export function parseCollection(raw: RawCollection): { id: number; name: string; posterPath: string | null; backdropPath: string | null; parts: Omit<CollectionPart, "seenAt">[] } | null {
  if (typeof raw?.id !== "number" || typeof raw.name !== "string" || !raw.name.trim()) return null;
  const parts: Omit<CollectionPart, "seenAt">[] = [];
  const seen = new Set<number>();
  for (const p of (Array.isArray(raw.parts) ? raw.parts : []) as RawPart[]) {
    if (typeof p?.id !== "number" || typeof p.title !== "string" || !p.title.trim() || p.adult === true || seen.has(p.id)) continue;
    seen.add(p.id);
    parts.push({
      id: p.id,
      title: p.title.trim(),
      date: typeof p.release_date === "string" && DATE.test(p.release_date) ? p.release_date : null,
      poster: typeof p.poster_path === "string" && p.poster_path.startsWith("/") ? p.poster_path : null,
    });
  }
  return {
    id: raw.id,
    name: raw.name.trim(),
    posterPath: typeof raw.poster_path === "string" ? raw.poster_path : null,
    backdropPath: typeof raw.backdrop_path === "string" ? raw.backdrop_path : null,
    parts,
  };
}

/** Parts in release order (earliest first); undated parts last, ties by id. */
export function orderParts<T extends { id: number; date: string | null }>(parts: readonly T[]): T[] {
  return [...parts].sort((a, b) => {
    if (a.date && b.date) return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id;
    if (a.date) return -1;
    if (b.date) return 1;
    return a.id - b.id;
  });
}

/** 1-based place of a movie in the collection's release order (null: not a part). */
export function partNumber(parts: readonly { id: number; date: string | null }[], id: number): number | null {
  const i = orderParts(parts).findIndex((p) => p.id === id);
  return i < 0 ? null : i + 1;
}

/** How many of the parts the viewer has watched. */
export function seenCount(parts: readonly { id: number }[], watched: ReadonlySet<number> | readonly number[]): number {
  const set = watched instanceof Set ? watched : new Set(watched);
  return parts.filter((p) => set.has(p.id)).length;
}

/** "Becky Collection" → "Becky". */
export function seriesName(collectionName: string): string {
  const n = collectionName.replace(/\s+collection\s*$/i, "").trim();
  return n || collectionName.trim();
}

const stripThe = (n: string) => n.replace(/^the\s+/i, "");

/** "the Becky series" / "the Hunger Games series" (for "Part 2 of …"). */
export function seriesPhrase(collectionName: string): string {
  return `the ${stripThe(seriesName(collectionName))} series`;
}

/** "The Becky series" (the movie page's section title). */
export function seriesTitle(collectionName: string): string {
  return `The ${stripThe(seriesName(collectionName))} series`;
}

/** "A new Becky movie" / "A new movie in the Hunger Games series" (the name reads badly after "A new" when it starts with "The"). */
export function newMovieOf(collectionName: string): string {
  const n = seriesName(collectionName);
  return /^the\s/i.test(n) ? `A new movie in ${seriesPhrase(collectionName)}` : `A new ${n} movie`;
}

/**
 * The parts to store after a refresh: parts we already had keep their `seenAt`; a part new to an already-stored collection gets today;
 * on the first storing (`prev` null) every part is the baseline (`seenAt` null), so backfilling a collection never makes old parts "new".
 */
export function mergeParts(prev: readonly CollectionPart[] | null, next: readonly Omit<CollectionPart, "seenAt">[], today: string): CollectionPart[] {
  const had = new Map((prev ?? []).map((p) => [p.id, p]));
  return next.map((p) => ({ ...p, seenAt: prev ? (had.get(p.id) ? had.get(p.id)!.seenAt : today) : null }));
}

/**
 * Is this part worth telling people about, as of `today`? A part that is still ahead (announced, dated) always is; a part first seen
 * after the collection was stored (`seenAt`) also is when it came out within the last NEW_PART_WINDOW_DAYS days. Baseline parts that
 * are already out never are (that's the old catalog), and neither are undated parts.
 */
export function isAnnounceable(p: CollectionPart, today: string): boolean {
  if (!p.date) return false;
  if (p.date > today) return true;
  return p.seenAt !== null && p.date >= addDays(today, -NEW_PART_WINDOW_DAYS);
}

/** "the new Becky movie" / "the latest in the Hunger Games series" (after a title: "<Title>, the new Becky movie, is now in theaters"). */
export function latestOf(collectionName: string): string {
  const n = seriesName(collectionName);
  return /^the\s/i.test(n) ? `the latest in ${seriesPhrase(collectionName)}` : `the new ${n} movie`;
}

/**
 * Does `part` count as a new part for someone who watched `watched` (id, release date, day they marked it watched in US time)?
 * They must have watched an earlier-released part (so it's a sequel to something they saw), and the part must come after they marked
 * it watched (a part that was already out when they watched is no news). Never the part itself.
 */
export function isNewPartFor(part: CollectionPart, watched: readonly { id: number; date: string | null; watchedOn: string }[]): boolean {
  if (!part.date) return false;
  return watched.some((w) => w.id !== part.id && !!w.date && w.date < part.date! && w.watchedOn < part.date!);
}

/** The "Coming Nov 4" / "2020" chip of a part in the series row (our best date for it, passed by the caller, else TMDB's). */
export function partChip(date: string | null, today: string): string {
  if (!date) return "Date TBA";
  return date > today ? `Coming ${fmtShort(date, today)}` : date.slice(0, 4);
}

/** What we know of a part's own movie row (it may not exist). */
export type PartMovie = { usTheatricalDate: string | null; upcomingHomeDate: string | null; upcomingHomeService: string | null } | null;

/**
 * How a newly announced part is coming, for the notification: "In theaters Nov 4" (a future US theatrical date), "On Netflix Dec 12" /
 * "Digital Dec 9" (an announced home date), "Coming Nov 4" (only TMDB's own date) or already "out" (released within the window).
 */
export function announceWhen(part: Pick<CollectionPart, "date">, movie: PartMovie, today: string, serviceName: string | null): { kind: "theaters" | "home" | "coming" | "out"; date: string | null; service: string | null } {
  if (movie?.usTheatricalDate && movie.usTheatricalDate > today) return { kind: "theaters", date: movie.usTheatricalDate, service: null };
  if (movie?.upcomingHomeDate && movie.upcomingHomeDate > today) return { kind: "home", date: movie.upcomingHomeDate, service: serviceName };
  if (part.date && part.date > today) return { kind: "coming", date: part.date, service: null };
  return { kind: "out", date: part.date, service: null };
}

/** The notification sentence for a new part, e.g. "A new Becky movie is coming: The Last Temptation of Becky, in theaters Nov 4." (parts are plain strings; the page renders the title in bold). */
export function newPartWhen(p: { kind: "theaters" | "home" | "coming" | "out"; date: string | null; service: string | null }, today: string): string {
  const d = p.date ? fmtShort(p.date, today) : "";
  if (p.kind === "out") return "out now";
  if (p.kind === "theaters") return `in theaters ${d}`;
  if (p.kind === "home") return p.service ? `on ${p.service} ${d}` : `on digital ${d}`;
  return `coming ${d}`;
}
