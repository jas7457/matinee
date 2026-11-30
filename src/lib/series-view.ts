import "server-only";
import { db as appDb } from "@/db";
import { getMoviesByIds, type MovieItem, type Thresholds } from "./movies-query";
import { orderParts, partChip, partNumber, seenCount, seriesPhrase, seriesTitle } from "./collections";
import { todayIn, type CountryCode } from "./countries";
import type { Shelf } from "./shelves";
import { getTitleStates } from "./titles";
import { ensureCollection } from "@/sync/ondemand";

export type SeriesPartView = {
  id: number;
  number: number;
  current: boolean;
  /** Poster chip: "This movie", "Coming Nov 4" or the year. */
  chip: string;
  /** We hold it (scores and services come from our data); otherwise TMDB's poster and title only. */
  held: boolean;
  released: boolean;
  item: MovieItem;
};

export type SeriesView = {
  collectionId: number;
  title: string;
  /** "the Becky series" */
  phrase: string;
  /** This movie's place in release order. */
  partNo: number;
  parts: SeriesPartView[];
  /** Parts the viewer has marked Watched (null: signed out). */
  seen: number | null;
  /** The weekly refresh is due: the caller refreshes it after the response. */
  stale: boolean;
  /** Shelf states of the parts, for the page's TitlesProvider. */
  states: Record<number, { status: Shelf; rating: number | null }>;
};

/** A part we don't hold: TMDB's poster, title and year, no scores or services. */
function tmdbOnlyItem(p: { id: number; title: string; poster: string | null }): MovieItem {
  const none = { value: null, count: null, faded: false };
  return {
    tmdbId: p.id, title: p.title, posterPath: p.poster, backdropPath: null, posterColor: null, trailerKey: null, overview: null, runtime: null,
    usTheatricalDate: null, homeReleaseDate: null, homeFallback: false, homeLabel: "", theatersLabel: "", atHome: false, genres: [],
    tomatometer: none, popcornmeter: none, imdb: none, where: [],
  };
}

/** The series this movie belongs to, ready for the page: null when it has no collection, only one part, or the collection can't be had. */
export async function getSeriesView(opts: { movieId: number; collectionId: number | null; userId: string | null; thresholds: Thresholds; country: CountryCode; today?: string }): Promise<SeriesView | null> {
  if (!opts.collectionId) return null;
  const today = opts.today ?? todayIn(opts.country);
  const { row, stale } = await ensureCollection(appDb, opts.collectionId);
  if (!row) return null;
  const ordered = orderParts(row.parts);
  if (ordered.length < 2 || !ordered.some((p) => p.id === opts.movieId)) return null;

  const ids = ordered.map((p) => p.id);
  const [held, states] = await Promise.all([
    getMoviesByIds(appDb, ids, opts.thresholds, { country: opts.country, includeUnlisted: true }),
    opts.userId ? getTitleStates(appDb, opts.userId, ids).catch(() => ({})) : Promise.resolve({}),
  ]);
  const heldBy = new Map(held.map((m) => [m.tmdbId, m]));
  const parts = ordered.map((p, i): SeriesPartView => {
    const item = heldBy.get(p.id) ?? tmdbOnlyItem(p);
    // Our US theatrical date wins when it is still ahead (TMDB's date is the earliest worldwide, e.g. a festival).
    const ahead = item.usTheatricalDate && item.usTheatricalDate > today ? item.usTheatricalDate : p.date && p.date > today ? p.date : null;
    const date = ahead ?? p.date;
    const current = p.id === opts.movieId;
    return {
      id: p.id,
      number: i + 1,
      current,
      chip: current ? "This movie" : partChip(date, today),
      held: heldBy.has(p.id),
      released: !ahead,
      item: { ...item, title: item.title || p.title },
    };
  });
  const watched = Object.entries(states).filter(([, s]) => s.status === "watched").map(([id]) => Number(id));
  return {
    collectionId: row.id,
    title: seriesTitle(row.name),
    phrase: seriesPhrase(row.name),
    partNo: partNumber(row.parts, opts.movieId)!,
    parts,
    seen: opts.userId ? seenCount(ordered, watched) : null,
    stale,
    states,
  };
}
