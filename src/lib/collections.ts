/**
 * Movie series (TMDB collections): parsing, release order, "Part N", "You've seen 1 of 3". Pure, shared by the
 * sync (src/sync/collections.ts) and the movie page.
 */
import type { CollectionPart } from "../db/schema";
import { fmtShort } from "./format";

export type { CollectionPart };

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

/**
 * The parts to store after a refresh: parts we already had keep their `seenAt`; a part new to an already-stored collection gets today;
 * on the first storing (`prev` null) every part is the baseline (`seenAt` null), so backfilling a collection never makes old parts "new".
 */
export function mergeParts(prev: readonly CollectionPart[] | null, next: readonly Omit<CollectionPart, "seenAt">[], today: string): CollectionPart[] {
  const had = new Map((prev ?? []).map((p) => [p.id, p]));
  return next.map((p) => ({ ...p, seenAt: prev ? (had.get(p.id) ? had.get(p.id)!.seenAt : today) : null }));
}

/** The "Coming Nov 4" / "2020" chip of a part in the series row (our best date for it, passed by the caller, else TMDB's). */
export function partChip(date: string | null, today: string): string {
  if (!date) return "Date TBA";
  return date > today ? `Coming ${fmtShort(date, today)}` : date.slice(0, 4);
}
