import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type { PosterPalette } from "../lib/poster-color";

/**
 * A streaming service as shown in the filter (e.g. "Netflix").
 * Several TMDB providers can map to one service
 * (e.g. "Netflix" + "Netflix Standard with Ads").
 */
export const services = pgTable("services", {
  key: text("key").primaryKey(), // e.g. "netflix"
  name: text("name").notNull(),
  logoPath: text("logo_path"), // TMDB image path
  sortOrder: integer("sort_order").notNull().default(1000),
  isFeatured: boolean("is_featured").notNull().default(false), // the must-haves shown first
  /** Brand color ("#rrggbb") taken from the logo at sync time; BRAND_COLORS in src/lib/services.ts overrides it. */
  brandColor: text("brand_color"),
});

/** A raw TMDB / JustWatch watch provider. */
export const providers = pgTable("providers", {
  id: integer("id").primaryKey(), // TMDB provider_id
  name: text("name").notNull(),
  logoPath: text("logo_path"),
  displayPriority: integer("display_priority"),
  serviceKey: text("service_key").references(() => services.key),
});

export const genres = pgTable("genres", {
  id: integer("id").primaryKey(), // TMDB genre id
  name: text("name").notNull(),
});

export const movies = pgTable(
  "movies",
  {
    tmdbId: integer("tmdb_id").primaryKey(),
    imdbId: text("imdb_id"),
    title: text("title").notNull(),
    /** Lowercased title without a leading "The", "A", "An" (for A–Z sort). */
    sortTitle: text("sort_title").notNull(),
    overview: text("overview"),
    posterPath: text("poster_path"),
    backdropPath: text("backdrop_path"),
    /** Dominant color of the poster ("#rrggbb"), computed from the w92 poster (src/lib/poster-color.ts). Tints hovers, glows and the movie page. */
    posterColor: text("poster_color"),
    /** { dominant, accent, shadow } hex colors from the poster; drives the movie page's look (src/lib/movie-theme.ts). `posterColor` = its dominant. */
    /** YouTube id of the best trailer (official Trailer > Trailer > Teaser), from TMDB videos; see src/lib/trailer.ts. */
    trailerKey: text("trailer_key"),
    posterPalette: jsonb("poster_palette").$type<PosterPalette>(),
    runtime: integer("runtime"),
    adult: boolean("adult").notNull().default(false),
    originalLanguage: text("original_language"),
    tmdbPopularity: real("tmdb_popularity"),
    tmdbVoteAverage: real("tmdb_vote_average"),
    tmdbVoteCount: integer("tmdb_vote_count"),

    /** Earliest US theatrical or limited release (TMDB release types 2, 3). */
    usTheatricalDate: date("us_theatrical_date"),
    /** US digital release (TMDB type 4; user-entered, may be missing). */
    usDigitalDate: date("us_digital_date"),
    /** US physical release (TMDB type 5). */
    usPhysicalDate: date("us_physical_date"),
    /** Digital release date according to MDBList (fallback when TMDB has none). */
    mdblistDigitalDate: date("mdblist_digital_date"),
    /** First day our sync saw it on any US service. */
    firstSeenAvailable: date("first_seen_available"),
    /** Best guess of the first day it was watchable at home (see homeReleaseDate in src/sync/logic.ts). */
    homeReleaseDate: date("home_release_date"),

    /** Available on at least one US service as of the last sync. */
    isAvailable: boolean("is_available").notNull().default(false),
    /** Passes the junk filter (see PLAN.md). Only these are listed. */
    isListed: boolean("is_listed").notNull().default(false),

    detailsFetchedAt: timestamp("details_fetched_at", { withTimezone: true }),
    /** When we last asked the Streaming Availability API for this movie's direct links (see src/sync/links.ts). */
    linksFetchedAt: timestamp("links_fetched_at", { withTimezone: true }),
    linksNextRefreshAt: timestamp("links_next_refresh_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("movies_listed_home_idx").on(t.isListed, t.homeReleaseDate),
    index("movies_imdb_idx").on(t.imdbId),
  ],
);

export const movieGenres = pgTable(
  "movie_genres",
  {
    movieId: integer("movie_id")
      .notNull()
      .references(() => movies.tmdbId, { onDelete: "cascade" }),
    genreId: integer("genre_id")
      .notNull()
      .references(() => genres.id),
  },
  (t) => [primaryKey({ columns: [t.movieId, t.genreId] }), index("movie_genres_genre_idx").on(t.genreId)],
);

/** How a movie can be watched. */
export type AvailabilityType = "flatrate" | "free" | "ads" | "rent" | "buy";

export const availability = pgTable(
  "availability",
  {
    movieId: integer("movie_id")
      .notNull()
      .references(() => movies.tmdbId, { onDelete: "cascade" }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => providers.id),
    type: text("type").$type<AvailabilityType>().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.movieId, t.providerId, t.type] }),
    index("availability_provider_idx").on(t.providerId),
  ],
);

/**
 * Direct links to a movie's page on a service (Streaming Availability API / Movie of the Night).
 * `serviceKey` is one of OUR service keys (src/lib/services.ts); unknown services are stored under a slug.
 * `type` is flatrate | free | rent | buy.
 */
export const watchLinks = pgTable(
  "watch_links",
  {
    movieId: integer("movie_id")
      .notNull()
      .references(() => movies.tmdbId, { onDelete: "cascade" }),
    serviceKey: text("service_key").notNull(),
    type: text("type").notNull(),
    link: text("link").notNull(),
    videoLink: text("video_link"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.movieId, t.serviceKey, t.type] })],
);

/** Scores from MDBList, each with the count it is based on. */
export const ratings = pgTable("ratings", {
  movieId: integer("movie_id")
    .primaryKey()
    .references(() => movies.tmdbId, { onDelete: "cascade" }),
  rtCritic: integer("rt_critic"), // Tomatometer 0–100
  rtCriticCount: integer("rt_critic_count"), // number of critic reviews
  rtAudience: integer("rt_audience"), // Popcornmeter 0–100
  rtAudienceCount: integer("rt_audience_count"),
  imdbRating: real("imdb_rating"), // 0–10
  imdbVotes: integer("imdb_votes"),
  metacritic: integer("metacritic"), // 0–100
  metacriticCount: integer("metacritic_count"),
  letterboxd: real("letterboxd"), // 0–5
  letterboxdVotes: integer("letterboxd_votes"),
  tmdbScore: integer("tmdb_score"), // 0–100
  tmdbVotes: integer("tmdb_votes"),
  rtUrl: text("rt_url"), // RT path, e.g. "/m/jaws"
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  nextRefreshAt: timestamp("next_refresh_at", { withTimezone: true }),
});

/** Small key/value store for the sync job (cursors, last run info). */
export const syncState = pgTable("sync_state", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
