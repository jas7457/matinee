import { and, desc, eq, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "../db/schema";
import { ACTIVITY_MAX, type ActivityTitle } from "./activity-view";
import { getMoviesByIds, type Thresholds } from "./movies-query";
import type { Relation } from "./social";
import { canSee } from "./social";
import { showAsMovie } from "./show-as-movie";
import { getShowsByIds, type ShowItem } from "./shows-query";
import { titleKey } from "./title-key";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PgDatabase<any, typeof schema>;
const { movies, shows, userTitles: ut } = schema;

/**
 * Whose titles to load and how the viewer relates to them. `shelvesVisible` is the owner's `shelves_visibility` as decided for THIS viewer
 * (`getProfile` computes it; for my own shelves it is true). When it is false nothing is returned: shelves, ratings and their dates follow
 * that one setting, so there is nothing a viewer without it may see. Blocks make `getProfile` return nothing at all (404), upstream of this.
 */
export type ActivityOwner = { id: string; relation: Relation; shelvesVisible: boolean };
export const selfOwner = (userId: string): ActivityOwner => ({ id: userId, relation: "self", shelvesVisible: true });

/** A title for the card grid: the view model (`ActivityTitle`, movies and shows alike) plus the real show item of a TV show. */
export type ActivityEntry = ActivityTitle & { show?: ShowItem };

/**
 * ONE read of a person's titles for the activity browser (Library = mine, profile = a friend's): every shelf, movies and shows together,
 * most recently moved first, capped at `ACTIVITY_MAX`. Shaped for the viewer: `hasReview` is true only for a review the viewer may read
 * (a private review never shows up, not even as a count or a filter result); `nowStreaming` only for the owner themselves. The review
 * TEXT is never read here. Filtering and sorting happen in `applyActivityView`.
 */
export async function loadActivity(db: Db, owner: ActivityOwner, t: Thresholds, max = ACTIVITY_MAX): Promise<ActivityEntry[]> {
  if (!owner.shelvesVisible) return [];
  const rows = await db
    .select({
      mediaType: ut.mediaType,
      tmdbId: ut.tmdbId,
      status: ut.status,
      addedAt: ut.addedAt,
      statusChangedAt: ut.statusChangedAt,
      watchedAt: ut.watchedAt,
      rating: ut.rating,
      ratedAt: ut.ratedAt,
      hasReview: sql<boolean>`${ut.review} is not null`,
      reviewVisibility: ut.reviewVisibility,
      availableAtAdd: ut.availableAtAdd,
      notifiedAt: ut.notifiedAt,
      first: movies.firstUsReleaseDate,
      sortTitle: movies.sortTitle,
      home: movies.homeReleaseDate,
      soon: movies.upcomingHomeDate,
      showFirst: shows.firstAirDate,
      showSort: shows.sortName,
      showLatest: shows.latestSeasonAirDate,
    })
    .from(ut)
    .leftJoin(movies, and(eq(ut.mediaType, "movie"), eq(movies.tmdbId, ut.tmdbId)))
    .leftJoin(shows, and(eq(ut.mediaType, "tv"), eq(shows.tmdbId, ut.tmdbId)))
    .where(eq(ut.userId, owner.id))
    .orderBy(desc(ut.statusChangedAt), desc(ut.tmdbId))
    .limit(max);
  const ids = (m: "movie" | "tv") => rows.filter((r) => r.mediaType === m).map((r) => r.tmdbId);
  const [ms, ss] = await Promise.all([getMoviesByIds(db as never, ids("movie"), t, { includeUnlisted: true }), getShowsByIds(db as never, ids("tv"), t, { includeUnlisted: true })]);
  const movieBy = new Map(ms.map((m) => [m.tmdbId, m]));
  const showBy = new Map(ss.map((s) => [s.tmdbId, s]));
  const self = owner.relation === "self";
  return rows.flatMap((r): ActivityEntry[] => {
    const shared = {
      key: titleKey(r.mediaType, r.tmdbId),
      mediaType: r.mediaType,
      tmdbId: r.tmdbId,
      status: r.status,
      addedAt: r.addedAt,
      statusChangedAt: r.statusChangedAt,
      watchedAt: r.watchedAt,
      rating: r.rating,
      ratedAt: r.rating !== null ? r.ratedAt : null,
      hasReview: r.hasReview && canSee(r.reviewVisibility, owner.relation),
    };
    if (r.mediaType === "tv") {
      const show = showBy.get(r.tmdbId);
      return show ? [{ ...shared, firstReleaseDate: r.showFirst ?? null, sortTitle: r.showSort ?? "", streamDate: r.showLatest ?? r.showFirst ?? null, nowStreaming: false, movie: showAsMovie(show), show }] : [];
    }
    const movie = movieBy.get(r.tmdbId);
    if (!movie) return [];
    return [
      {
        ...shared,
        firstReleaseDate: r.first ?? null,
        sortTitle: r.sortTitle ?? "",
        streamDate: r.home ?? r.soon ?? null,
        nowStreaming: self && r.status === "want_to_watch" && !r.availableAtAdd && r.notifiedAt !== null && movie.where.length > 0,
        movie,
      },
    ];
  });
}
