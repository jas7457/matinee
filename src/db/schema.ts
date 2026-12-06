import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { BlankRuns } from "../lib/mdblist";
import type { PosterPalette } from "../lib/poster-color";
import { SHELVES, type Shelf } from "../lib/shelves";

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
    /** Earliest of the three US dates above (theatrical, digital, physical): the movie's "Released" year for the filter and the catalog era. */
    firstUsReleaseDate: date("first_us_release_date"),

    /** Available on at least one US service as of the last sync. */
    isAvailable: boolean("is_available").notNull().default(false),
    /** Passes the junk filter (see PLAN.md). Only these are listed. */
    isListed: boolean("is_listed").notNull().default(false),

    /** Playing in US theaters right now (set by the daily theaters step, src/sync/theaters.ts; independent of is_listed). */
    inTheaters: boolean("in_theaters").notNull().default(false),
    /** The day our sync first flagged it as in theaters (cleared when it drops out). */
    inTheatersSince: date("in_theaters_since"),
    /** When the theaters step last looked at it. */
    inTheatersCheckedAt: timestamp("in_theaters_checked_at", { withTimezone: true }),

    /**
     * "Coming soon" (src/sync/upcoming.ts; set by syncMovie from TMDB's US release dates, only for movies that pass the upcoming
     * junk filter). Real announced dates only, never guesses. Cleared (null) once the movie is out or TMDB drops the date.
     */
    /** First US theatrical / limited date, when it is still ahead (the movie hasn't opened). */
    upcomingTheatricalDate: date("upcoming_theatrical_date"),
    /** Next announced US digital date (TMDB type 4), when still ahead and the movie isn't already at home. */
    upcomingHomeDate: date("upcoming_home_date"),
    /** Our service key when that date is a streaming premiere on a known service (TMDB's release note, e.g. "Netflix"); null = plain digital (rent / buy). */
    upcomingHomeService: text("upcoming_home_service"),
    /** When the upcoming step last looked at it. */
    upcomingCheckedAt: timestamp("upcoming_checked_at", { withTimezone: true }),

    /** TMDB collection ("series") this movie belongs to (`belongs_to_collection` in its details); null = none, or not checked yet (see collectionCheckedAt). */
    collectionId: integer("collection_id"),
    /** When we last read `belongs_to_collection` for this movie (null: never; the targeted backfill and every details call set it). */
    collectionCheckedAt: timestamp("collection_checked_at", { withTimezone: true }),

    detailsFetchedAt: timestamp("details_fetched_at", { withTimezone: true }),
    /** When we last asked the Streaming Availability API for this movie's direct links (see src/sync/links.ts). */
    linksFetchedAt: timestamp("links_fetched_at", { withTimezone: true }),
    linksNextRefreshAt: timestamp("links_next_refresh_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("movies_listed_home_idx").on(t.isListed, t.homeReleaseDate),
    index("movies_listed_released_idx").on(t.isListed, t.firstUsReleaseDate),
    index("movies_imdb_idx").on(t.imdbId),
    index("movies_in_theaters_idx").on(t.inTheaters, t.usTheatricalDate),
    index("movies_upcoming_theatrical_idx").on(t.upcomingTheatricalDate).where(sql`${t.upcomingTheatricalDate} is not null`),
    index("movies_upcoming_home_idx").on(t.upcomingHomeDate).where(sql`${t.upcomingHomeDate} is not null`),
    index("movies_collection_idx").on(t.collectionId).where(sql`${t.collectionId} is not null`),
  ],
);

/** One movie of a collection, compact (stored in `collections.parts`). */
export type CollectionPart = {
  id: number;
  title: string;
  /** TMDB release date "YYYY-MM-DD" (earliest worldwide), null = undated. */
  date: string | null;
  poster: string | null;
  /** The day we first saw this part in the collection; null = it was there when we first stored the collection (the baseline, never "new"). */
  seenAt: string | null;
};

/**
 * TMDB collections ("series": Becky, Mission: Impossible …), fetched once per collection from `/collection/{id}` and refreshed weekly
 * (src/sync/collections.ts). `parts` is in TMDB's order; use `orderParts` (src/lib/collections.ts) for release order.
 */
export const collections = pgTable("collections", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  posterPath: text("poster_path"),
  backdropPath: text("backdrop_path"),
  parts: jsonb("parts").$type<CollectionPart[]>().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  /** When we first stored it: parts first seen after this are "new parts" (see detectNewParts). */
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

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
    /** ISO 3166-1 alpha-2 (src/lib/countries.ts): where this offer exists. */
    country: text("country").notNull().default("US"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.movieId, t.country, t.providerId, t.type] }),
    index("availability_provider_idx").on(t.providerId, t.country),
    check("availability_country_valid", sql`${t.country} ~ '^[A-Z]{2}$'`),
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
    /** Country the link works in (Streaming Availability's `country`); only 'US' links exist today. */
    country: text("country").notNull().default("US"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.movieId, t.country, t.serviceKey, t.type] }), check("watch_links_country_valid", sql`${t.country} ~ '^[A-Z]{2}$'`)],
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
  /** Per score source: how many fetches in a row came back blank and since when (`BlankRuns`, src/lib/mdblist.ts): a stored score is only cleared by a blank that lasts. */
  blankRuns: jsonb("blank_runs").$type<BlankRuns>(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  nextRefreshAt: timestamp("next_refresh_at", { withTimezone: true }),
});

/** Small key/value store for the sync job (cursors, last run info). */
export const syncState = pgTable("sync_state", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────────────────── accounts ─────────────────────────
 * user / session / account / verification are Better Auth's tables (names and columns are what its Drizzle adapter expects;
 * see https://www.better-auth.com/docs/concepts/database). Everything else in this section is ours and hangs off `user.id`
 * with ON DELETE CASCADE, so deleting a user deletes all their data.
 */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  /** Display name (from Google / Apple, editable in Settings). */
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  /** Avatar URL (Google gives one; Apple doesn't). */
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/** Who can see a user's shelves: only them ("private"), their friends, or any signed-in user ("public"). */
export type WatchlistVisibility = "private" | "friends" | "public";

/**
 * A user's profile: the defaults for the home page filters (instead of the browser cookie) plus social-ready fields.
 * One row per user, created the first time they save settings (or on first sign-in from their cookie prefs).
 * A NULL column = "not set, use the built-in default"; `languages = '{}'` means "any language".
 */
export const userSettings = pgTable(
  "user_settings",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Service keys (src/lib/services.ts / `services.key`), e.g. {netflix,hulu}. */
    services: text("services").array(),
    /** ISO 639-1 original languages; NULL = English only (built-in), empty = any language. */
    languages: text("languages").array(),
    minCritics: integer("min_critics"),
    minAudience: integer("min_audience"),
    minVotes: integer("min_votes"),
    /** Default "Released" filter, e.g. "2025-" or "2000-2010" (src/lib/movie-filters.ts); NULL = built-in (2025 and later). */
    released: text("released"),
    /** Unique public @handle for friends (lowercase, 3-20 of a-z 0-9 _; src/lib/validation.ts). Assigned automatically, editable in Settings. */
    handle: text("handle").unique(),
    /** When the user picked (or confirmed) their handle themselves: on /welcome after sign-up, or in Settings. NULL = still the automatic one. */
    handleChosenAt: timestamp("handle_chosen_at", { withTimezone: true }),
    /** Legacy, unused: superseded by `shelves_visibility`. */
    watchlistVisibility: text("watchlist_visibility").$type<WatchlistVisibility>().notNull().default("private"),
    /** Who may see this user's shelves and ratings (profile, movie page, activity feed). Owners and friends are enforced in src/lib/social.ts. */
    shelvesVisibility: text("shelves_visibility").$type<WatchlistVisibility>().notNull().default("friends"),
    /** Who may see this user's friends list (profile "Friends" tab). Owner and friends are enforced in src/lib/social.ts. */
    friendsVisibility: text("friends_visibility").$type<WatchlistVisibility>().notNull().default("friends"),
    /** Visibility a new review starts with (each review keeps its own `review_visibility`). */
    defaultReviewVisibility: text("default_review_visibility").$type<ReviewVisibility>().notNull().default("friends"),
    /** Global push switch (Settings → Notifications): false = no push alert of any type to any device; the per-type In-app / Push choices are untouched. No row / true = push as the per-type choices say. */
    pushEnabled: boolean("push_enabled").notNull().default(true),
    /** Home sections (backlog #2): the ENABLED keys among carousel | trending | popular | because | friends (src/lib/home-sections.ts). NULL = everything on (the built-in default); signed-out visitors keep the same choice in the `matinee_sections` cookie. */
    homeSections: text("home_sections").array(),
    /** Spoiler-free browsing (Settings → Browsing): true = no scores, star ratings or reviews of other people anywhere, no score sorts or filters. The user's own ratings still save. See PLAN "Hide ratings (spoiler-free)". */
    hideRatings: boolean("hide_ratings").notNull().default(false),
    /** Country whose streaming availability and release dates the user browses (src/lib/countries.ts, upper-case ISO code); NULL = the default country (US). */
    country: text("country"),
    /** UNUSED: the Activity feed always includes friends' reviews now (column kept; migrations stay additive). */
    feedFriendReviews: boolean("feed_friend_reviews").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("user_settings_country_valid", sql`${t.country} is null or ${t.country} ~ '^[A-Z]{2}$'`),
    check("user_settings_shelves_visibility_valid", sql`${t.shelvesVisibility} in ('private','friends','public')`),
    check("user_settings_friends_visibility_valid", sql`${t.friendsVisibility} in ('private','friends','public')`),
    check("user_settings_review_visibility_valid", sql`${t.defaultReviewVisibility} in ('private','friends','public')`),
  ],
);

/** Where a title is on the user's shelves. One status per user and title. */
export { SHELVES, type Shelf };
export type MediaType = "movie" | "tv";
/** Who may read a review (the social phase). Stored now, enforced when friends exist. */
export type ReviewVisibility = "private" | "friends" | "public";

/**
 * A user's relationship with one title: its shelf (`status`), an optional star rating and an optional review. Goodreads-style:
 * one row per (user, media type, TMDB id); rating or reviewing a title that isn't shelved puts it on "watched".
 * `tmdbId` is ANY TMDB id (no foreign key to `movies`): saving a movie we don't know yet stores a `movies` row first
 * (`is_listed = false` when it isn't in our list) so it can be shown and the daily sync can check it. TV is reserved:
 * `media_type = 'tv'` rows are not written yet. Removing a title deletes the row (its rating and review too).
 *
 * `added_at` = first time it was shelved; `status_changed_at` = last move between shelves (the sort order of the library).
 * "Now streaming" notifications apply to `want_to_watch` rows with `available_at_add = false` and `notified_at IS NULL`.
 * `rating` is in quarter stars: 1..20 = 0.25..5 stars.
 */
export const userTitles = pgTable(
  "user_titles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    mediaType: text("media_type").$type<MediaType>().notNull().default("movie"),
    tmdbId: integer("tmdb_id").notNull(),
    status: text("status").$type<Shelf>().notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** When it was moved to "watched" (NULL on the other shelves). */
    watchedAt: timestamp("watched_at", { withTimezone: true }),
    /** It could already be watched at home when it was put on "want to watch": then there is nothing to notify about. */
    availableAtAdd: boolean("available_at_add").notNull().default(false),
    /** When we told the user it started streaming (a notification row was created). */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    /** Quarter stars, 1..20 (0.25..5). NULL = not rated. */
    rating: integer("rating"),
    ratedAt: timestamp("rated_at", { withTimezone: true }),
    /** Plain text, at most 5,000 characters. Always rendered as text, never as HTML. */
    review: text("review"),
    reviewVisibility: text("review_visibility").$type<ReviewVisibility>().notNull().default("friends"),
    reviewCreatedAt: timestamp("review_created_at", { withTimezone: true }),
    reviewUpdatedAt: timestamp("review_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.mediaType, t.tmdbId] }),
    index("user_titles_tmdb_idx").on(t.mediaType, t.tmdbId),
    index("user_titles_shelf_idx").on(t.userId, t.status, t.statusChangedAt),
    check("user_titles_rating_range", sql`${t.rating} is null or (${t.rating} between 1 and 20)`),
    check("user_titles_status_valid", sql`${t.status} in ('want_to_watch','watching','watched','stopped')`),
    check("user_titles_stopped_tv_only", sql`${t.status} <> 'stopped' or ${t.mediaType} = 'tv'`),
    check("user_titles_media_type_valid", sql`${t.mediaType} in ('movie','tv')`),
    check("user_titles_review_len", sql`${t.review} is null or char_length(${t.review}) between 1 and 5000`),
    check("user_titles_visibility_valid", sql`${t.reviewVisibility} in ('private','friends','public')`),
  ],
);

/**
 * "Not interested" (src/lib/not-interested.ts): a title the user doesn't want in discovery. NOT a shelf: it never counts as Watched or Want to watch and
 * has no rating or review. One row per (user, media type, TMDB id); no foreign key to `movies` / `shows` (any TMDB id, like `user_titles`). The browse
 * queries (At Home, In Theaters, TV, More like this, ...) anti-join it for the signed-in user; search, lists, profiles and the Library ignore it.
 * Marking a title that is on "Want to watch" takes it off that shelf; putting it on "Want to watch" clears this row.
 */
export const userNotInterested = pgTable(
  "user_not_interested",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    mediaType: text("media_type").$type<MediaType>().notNull().default("movie"),
    tmdbId: integer("tmdb_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Marking took the title off "Want to watch": the removed row's own values, kept so Undo can put it back exactly (same position in the shelf, no
     * "wants to watch" announcement to friends, arrival alerts as before). `had_shelf` false = nothing was removed (the prev_* columns are null).
     */
    hadShelf: boolean("had_shelf").notNull().default(false),
    prevAddedAt: timestamp("prev_added_at", { withTimezone: true }),
    prevStatusChangedAt: timestamp("prev_status_changed_at", { withTimezone: true }),
    prevAvailableAtAdd: boolean("prev_available_at_add"),
    prevNotifiedAt: timestamp("prev_notified_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.mediaType, t.tmdbId] }),
    index("user_not_interested_recent_idx").on(t.userId, t.createdAt),
    index("user_not_interested_title_idx").on(t.mediaType, t.tmdbId),
    check("user_not_interested_media_type_valid", sql`${t.mediaType} in ('movie','tv')`),
  ],
);

/** Per-user write counters for our own rate limiting (src/lib/rate-limit.ts): one row per user, bucket and minute. */
export const writeLimits = pgTable(
  "write_limits",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bucket, t.windowStart] })],
);

/**
 * "Sign in with Safari instead" for the installed app (src/lib/app-link.ts): the app starts a link (a short code for the person to type into
 * Safari + a long secret that only the app holds, in an HttpOnly cookie; we keep just its hash). Safari, signed in, approves the code; the app
 * then swaps its secret for its OWN session cookie, once. Rows live ~10 minutes and are swept on the next start.
 */
export const appLinkCodes = pgTable(
  "app_link_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    secretHash: text("secret_hash").notNull(),
    /** sha-256 of the starting IP (rate limiting only; never the address itself). */
    ipHash: text("ip_hash").notNull(),
    /** "iPhone", "iPad", "phone"... shown on the approval screen ("Sign in the Matinee app on this iPhone?"). */
    device: text("device").notNull().default("device"),
    status: text("status").notNull().default("pending"),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("app_link_codes_code_unique").on(t.code),
    uniqueIndex("app_link_codes_secret_unique").on(t.secretHash),
    index("app_link_codes_ip_idx").on(t.ipHash, t.createdAt),
    check("app_link_codes_status_valid", sql`${t.status} in ('pending','approved','consumed')`),
    check("app_link_codes_approved_has_user", sql`${t.status} = 'pending' or ${t.userId} is not null`),
  ],
);

/** Better Auth's own rate limiter storage for the auth endpoints (`rateLimit.storage: "database"`). */
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export type NotificationType =
  | "now_streaming"
  | "now_in_theaters"
  | "friend_request"
  | "friend_accepted"
  | "list_joined"
  | "list_items_added"
  // A friend shared a list with you (visibility "Specific friends").
  | "list_invited"
  // A friend shared a smart list with you (visibility "Specific friends"); payload: ViewPayload.
  | "view_invited"
  // Removed (no longer created, listed or pushed): old rows stay in the table and are hidden by `listNotifications` / `unreadCount`.
  | "series_new_part"
  | "series_part_arrived"
  // TV (src/sync/tv-notify.ts): a release day ("drop") of a show on Watching, a new season announced, a season premiere, a Want-to-watch show reaching the user's services.
  | "tv_new_episodes"
  | "tv_season_announced"
  | "tv_season_premiere"
  | "tv_on_your_services"
  // Friends' reviews, bundled: one row per recipient per day (dedupe_key = the US date).
  | "friend_review"
  // A Want-to-watch / Watching title leaves one of the user's streaming services within 7 days (src/sync/departures.ts; dedupe_key = "<service>-<date>").
  | "departure_soon";
/** How a release day reads: one episode, a double / range, a premiere batch, a part of a split season, a whole season at once. */
export type TvDropKind = "episode" | "episodes" | "premiere" | "part" | "season";
/**
 * Notification payloads hold only what is NOT TMDB data (service names, season / episode numbers, counts, dates, ids). The title and poster are looked up by
 * id (`notifications.media_type` + `tmdb_id`) from `movies` / `shows` when the bell or a push is rendered (TMDB's terms forbid keeping copies for long and
 * they go stale). `showName` / `title` / `posterPath` below exist ONLY on rows written before that change: readers use them as a fallback when the title
 * row is gone, and writers must not set them.
 */
export type LegacyTitleCopy = { /** @deprecated old rows only */ showName?: string; /** @deprecated old rows only */ posterPath?: string | null };
/** Payload of tv_new_episodes and tv_season_premiere: one drop of one show (episodes that share an air date). `total` = episodes of the season we know; `part` / `parts` only for kind "part". */
export type TvDropPayload = LegacyTitleCopy & { season: number; kind: TvDropKind; first: number; last: number; count: number; total: number; part: number | null; parts: number | null; date: string };
/** Payload of tv_season_announced: the season and its premiere date (`episodes` when TMDB lists them). */
export type TvSeasonPayload = LegacyTitleCopy & { season: number; date: string; episodes: number | null };
/** Payload of tv_on_your_services: the user's services that now carry the show. */
export type TvServicesPayload = LegacyTitleCopy & { services: string[] };
/**
 * Payload of friend_review: the day's bundle of friends' reviews for one recipient. Entries are the latest (≤ 30, oldest dropped); `userId` is the
 * author and is only used server-side (the page resolves their CURRENT name and handle, and drops authors who are no longer friends / were blocked / muted).
 * No review text is stored: only what to name (title, label, stars), so a later edit or delete can't leak through the bell.
 */
export type FriendReviewEntry = {
  userId: string;
  kind: "movie" | "tv" | "season" | "episode";
  tmdbId: number;
  season: number | null;
  episode: number | null;
  rating: number | null;
  at: string;
  /** @deprecated old entries only (a copy of TMDB's title / episode name / poster): the bell looks the current ones up by `kind` + `tmdbId`. */
  title?: string;
  /** @deprecated old entries only: the label is derived from `season` / `episode` now. */
  label?: string | null;
  /** @deprecated old entries only. */
  posterPath?: string | null;
};
export type FriendReviewPayload = { entries: FriendReviewEntry[] };
/** Payload of friend_request / friend_accepted: who did it (`userId` is only used server-side to resolve their current handle). */
export type FriendPayload = { userId: string; name: string; image: string | null };
/** Payload of list_joined / list_items_added / list_invited: the list (by slug; its current name is looked up), who did it (`userId`, server-side only) and, for adds, how many movies since the notification started. */
export type ListPayload = { slug: string; userId: string; count?: number };
/** Payload of view_invited: the smart list (by id; its current name is looked up) and its owner (`userId`, server-side only). */
export type ViewPayload = { viewId: string; userId: string };
export type NowStreamingPayload = {
  /** Names of the services it is on (stream/free first, then rent/buy). */
  services: string[];
  /** @deprecated old rows only (see LegacyTitleCopy). */
  title?: string;
  /** @deprecated old rows only. */
  posterPath?: string | null;
};

/** Payload of now_in_theaters: nothing (the movie is `tmdb_id`); old rows also carry a copy of its title and poster. */
/** Payload of departure_soon: our service key ("netflix") and the last day on it ("2026-12-12"). The service's name and the title are looked up when rendered. */
export type DeparturePayload = { service: string; date: string };
export type NowInTheatersPayload = { /** @deprecated old rows only. */ title?: string; /** @deprecated old rows only. */ posterPath?: string | null };

/**
 * In-app notifications, written by the daily sync. This table is also the outbox for future channels: a push / email sender
 * can read rows it hasn't delivered yet and record that elsewhere (e.g. a `notification_deliveries` table), no change here.
 * At most one per user, type and movie (`notifications_unique`), so reruns never double-notify (types without a movie would need
 * their own dedupe key: NULL tmdb_ids are distinct in a unique index).
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").$type<NotificationType>().notNull(),
    mediaType: text("media_type").$type<MediaType>().notNull().default("movie"),
    tmdbId: integer("tmdb_id"),
    payload: jsonb("payload").$type<NowStreamingPayload | NowInTheatersPayload | FriendPayload | ListPayload | ViewPayload | TvDropPayload | TvSeasonPayload | TvServicesPayload | FriendReviewPayload | DeparturePayload>().notNull(),
    /** Which occurrence of a repeating alert this is ("S2-2025-09-03" = a drop, "S3" = a season, "services"); NULL for the once-per-title types. */
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
    /**
     * Web push outbox. A new row is pending from the moment it is inserted (the default; migration 0023 adds the column WITHOUT backfilling, so old rows
     * stay NULL = never pushed); a bundle that gets new content is set pending again. `deliverPendingPush` sends what is pending and clears it.
     */
    pushPendingAt: timestamp("push_pending_at", { withTimezone: true }).defaultNow(),
    /** When a push for this row was last sent (bundles are throttled on it). */
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
  },
  (t) => [
    index("notifications_push_pending_idx").on(t.userId).where(sql`${t.pushPendingAt} is not null`),
    // Once per user, type and title for the types without a dedupe key. Partial because NULLs are distinct in a unique index
    // (a plain index including dedupe_key would stop deduplicating the old types).
    uniqueIndex("notifications_unique").on(t.userId, t.type, t.mediaType, t.tmdbId).where(sql`${t.dedupeKey} is null`),
    // Once per user, type, title AND occurrence for the TV types (one alert per release day of a show).
    uniqueIndex("notifications_unique_keyed").on(t.userId, t.type, t.mediaType, t.tmdbId, t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
  ],
);

/**
 * `user` has muted `mutedUser` (a friend): that friend's activity and reviews are hidden from the user's feed and their `friend_review`
 * notifications are not sent, while staying friends. Private: nothing here is ever shown to the muted person.
 */
export const userMutes = pgTable(
  "user_mutes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    mutedUserId: text("muted_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.mutedUserId] }), index("user_mutes_muted_idx").on(t.mutedUserId), check("user_mutes_not_self", sql`${t.userId} <> ${t.mutedUserId}`)],
);

/* ───────────────────────── social ─────────────────────────
 * Friends are mutual: one row per pair (in either direction). The requester sends, the addressee accepts or declines.
 * "declined" is kept so the requester can't re-send (it keeps looking "pending" to them); cancel / remove delete the row.
 */
export type FriendshipStatus = "pending" | "accepted" | "declined";

export const friendships = pgTable(
  "friendships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    addresseeId: text("addressee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status").$type<FriendshipStatus>().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    // One row per PAIR, whichever way round.
    uniqueIndex("friendships_pair_unique").on(sql`least(${t.requesterId}, ${t.addresseeId})`, sql`greatest(${t.requesterId}, ${t.addresseeId})`),
    index("friendships_addressee_idx").on(t.addresseeId, t.status),
    index("friendships_requester_idx").on(t.requesterId, t.status),
    check("friendships_not_self", sql`${t.requesterId} <> ${t.addresseeId}`),
    check("friendships_status_valid", sql`${t.status} in ('pending','accepted','declined')`),
  ],
);

/** `blocker` has blocked `blocked`: they can't see each other (profile 404, no search, no feed) and any friendship is gone. */
export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index("user_blocks_blocked_idx").on(t.blockedId),
    check("user_blocks_not_self", sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);

/**
 * A named combination of filters the user saved on a page ("Netflix 80%+") and re-applies with one click (src/lib/saved-views.ts).
 * `params` = the EFFECTIVE filter params at save time in canonical form (src/lib/view-params.ts), only keys valid for `scope`.
 * Names are unique per user and scope, case-insensitively; at most 20 per user and scope (enforced in code).
 */
export const savedViews = pgTable(
  "saved_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Which page: 'home' (At Home), 'theaters' (In Theaters) or 'tv' (Streaming). */
    scope: text("scope").notNull(),
    name: text("name").notNull(),
    params: jsonb("params").$type<Record<string, string>>().notNull(),
    position: integer("position").notNull().default(0),
    /** Pinned to the page's filter bar as a pill (at most 3 per user and scope, enforced in code). */
    pinned: boolean("pinned").notNull().default(false),
    /** When the owner last looked at the smart list's page: "New" = arrived after this day (written by an explicit action, never by a page view). Existing rows start at the migration. */
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** Who may open it, like a list's visibility (src/lib/list-access.ts): private (the owner), invited ("Specific friends", `saved_view_invites`), friends, link (anyone with the URL: the random id is the secret) or public. Rules: src/lib/smart-list-access.ts. */
    visibility: text("visibility").notNull().default("private"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("saved_views_name_unique").on(t.userId, t.scope, sql`lower(${t.name})`),
    index("saved_views_user_scope_idx").on(t.userId, t.scope, t.position),
    check("saved_views_scope_valid", sql`${t.scope} in ('home','theaters','tv')`),
    check("saved_views_visibility_valid", sql`${t.visibility} in ('private','invited','friends','link','public')`),
    check("saved_views_name_len", sql`char_length(${t.name}) between 1 and 40`),
  ],
);

/* ───────────────────────── lists ─────────────────────────
 * User-made lists of movies (src/lib/lists.ts; who may do what: src/lib/list-access.ts).
 */
/** `invited` = "Specific friends": the owner's friends who have a row in `list_invites` can view (not edit). */
export type ListVisibility = "private" | "invited" | "link" | "friends" | "public";

/**
 * A list. `slug` is the public id in URLs (/l/<slug>), `share_token` is a separate secret for the share / join link
 * (/l/<slug>?k=<share_token>): regenerating it invalidates old links for new viewers and joiners. `cover_movie_id` (a TMDB id,
 * no foreign key) = "use this movie's backdrop as the cover"; NULL = automatic collage of the first posters.
 * Name and description are plain text, only ever rendered as React text.
 */
export const lists = pgTable(
  "lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    ranked: boolean("ranked").notNull().default(false),
    visibility: text("visibility").$type<ListVisibility>().notNull().default("private"),
    /** Anyone signed in who has the share link may join as a collaborator (add movies, edit and remove their own). */
    collaborative: boolean("collaborative").notNull().default(false),
    shareToken: text("share_token").notNull(),
    coverMovieId: integer("cover_movie_id"),
    /** Which table `cover_movie_id` (a TMDB id) points into: a movie, or a TV show on the list. */
    coverMediaType: text("cover_media_type").$type<MediaType>().notNull().default("movie"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lists_slug_unique").on(t.slug),
    index("lists_owner_idx").on(t.ownerId, t.updatedAt),
    check("lists_name_len", sql`char_length(${t.name}) between 1 and 80`),
    check("lists_description_len", sql`char_length(${t.description}) <= 1000`),
    check("lists_visibility_valid", sql`${t.visibility} in ('private','invited','link','friends','public')`),
    check("lists_cover_media_valid", sql`${t.coverMediaType} in ('movie','tv')`),
  ],
);

/** One movie on a list. `position` orders the list (ranks when `lists.ranked`); `added_by` survives as NULL if that user is deleted. */
export const listItems = pgTable(
  "list_items",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    mediaType: text("media_type").$type<MediaType>().notNull().default("movie"),
    tmdbId: integer("tmdb_id").notNull(),
    position: integer("position").notNull(),
    /** Plain text, at most 500 characters. */
    note: text("note"),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.listId, t.mediaType, t.tmdbId] }),
    index("list_items_order_idx").on(t.listId, t.position),
    index("list_items_title_idx").on(t.mediaType, t.tmdbId),
    check("list_items_media_type_valid", sql`${t.mediaType} in ('movie','tv')`),
    check("list_items_note_len", sql`${t.note} is null or char_length(${t.note}) between 1 and 500`),
  ],
);

/**
 * Friends the owner invited to view a list whose visibility is `invited` ("Specific friends"): view only, never edit. The invite only counts
 * while the list is `invited`, the two are still friends and neither blocked the other (checked on every read). Removing the row revokes access.
 */
export const listInvites = pgTable(
  "list_invites",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.userId] }), index("list_invites_user_idx").on(t.userId)],
);

/** The friends invited to view a smart list whose visibility is "Specific friends" (the pattern of `list_invites`). An invite only counts while the two are still friends. */
export const savedViewInvites = pgTable(
  "saved_view_invites",
  {
    viewId: uuid("view_id")
      .notNull()
      .references(() => savedViews.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.viewId, t.userId] }), index("saved_view_invites_user_idx").on(t.userId)],
);

/** People who joined a collaborative list through its share link (the owner is not listed here). */
export const listCollaborators = pgTable(
  "list_collaborators",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.userId] }), index("list_collaborators_user_idx").on(t.userId)],
);

/* ───────────────────────── TV shows ─────────────────────────
 * Completely separate from movies: TMDB tv ids collide with movie ids, so shows have their own tables. They share only
 * `providers` / `services` (a streaming service is the same thing on both sides). Sync: src/sync/tv.ts; queries: src/lib/shows-query.ts.
 */

/** TMDB's TV genres differ from the movie ones (Action & Adventure, Sci-Fi & Fantasy, Reality, Kids, …). */
export const tvGenres = pgTable("tv_genres", {
  id: integer("id").primaryKey(), // TMDB tv genre id
  name: text("name").notNull(),
});

/** A network a show airs on, compact. `service` = our service key when the network is one we know (Netflix, Hulu, Apple TV …). */
export type ShowNetwork = { id: number; name: string; logo: string | null; service: string | null };
/** One season, compact (specials / season 0 are never stored). `airDate` null = no premiere date announced. */
export type ShowSeason = { n: number; airDate: string | null; episodes: number };

export const shows = pgTable(
  "shows",
  {
    tmdbId: integer("tmdb_id").primaryKey(),
    imdbId: text("imdb_id"),
    name: text("name").notNull(),
    /** Lowercased name without a leading "The", "A", "An" (for A–Z sort). */
    sortName: text("sort_name").notNull(),
    originalName: text("original_name"),
    originalLanguage: text("original_language"),
    overview: text("overview"),
    tagline: text("tagline"),
    firstAirDate: date("first_air_date"),
    lastAirDate: date("last_air_date"),
    /** TMDB: Returning Series / Ended / Canceled / In Production / Planned / Pilot. */
    status: text("status"),
    /** TMDB: Scripted / Reality / Documentary / Miniseries / Talk Show / News / Video. */
    type: text("type"),
    /** Seasons that have aired or are airing (specials / season 0 and announced-only seasons excluded). */
    numberOfSeasons: integer("number_of_seasons"),
    /** Episodes of those seasons (specials excluded). */
    numberOfEpisodes: integer("number_of_episodes"),
    /** Typical episode length in minutes. */
    episodeRunTime: integer("episode_run_time"),
    /** US content rating ("TV-MA"). */
    contentRating: text("content_rating"),
    networks: jsonb("networks").$type<ShowNetwork[]>(),
    createdBy: jsonb("created_by").$type<{ id: number; name: string }[]>(),
    originCountry: jsonb("origin_country").$type<string[]>(),
    /** Seasons with their premiere dates (no specials): "S1 Jun 2022 · S2 Jun 2023 …" on the show page. */
    seasons: jsonb("seasons").$type<ShowSeason[]>(),
    posterPath: text("poster_path"),
    backdropPath: text("backdrop_path"),
    posterColor: text("poster_color"),
    posterPalette: jsonb("poster_palette").$type<PosterPalette>(),
    trailerKey: text("trailer_key"),
    /** TMDB recommendation ids (best first) for "More like this" (intersected with listed shows at query time). */
    recommendedIds: jsonb("recommended_ids").$type<number[]>(),
    tmdbPopularity: real("tmdb_popularity"),
    tmdbVoteAverage: real("tmdb_vote_average"),
    tmdbVoteCount: integer("tmdb_vote_count"),
    adult: boolean("adult").notNull().default(false),

    /** The latest season with an air date on or before today (specials ignored): its number and premiere day. */
    latestSeasonNumber: integer("latest_season_number"),
    latestSeasonAirDate: date("latest_season_air_date"),
    /** An announced future season premiere (a future dated season, or the next episode when it is episode 1); a show that hasn't premiered yet has season 1 here. */
    nextSeasonNumber: integer("next_season_number"),
    nextSeasonAirDate: date("next_season_air_date"),
    /** TMDB's next episode to air (any episode: a new week of an airing season, or a premiere). */
    nextEpisodeAirDate: date("next_episode_air_date"),

    /** On at least one US service (flatrate / free / ads / rent / buy) as of the last details sync. */
    isAvailable: boolean("is_available").notNull().default(false),
    /** Passes the catalog rules (era, notability, genres, not adult); Now = listed + available, Coming soon = listed + an announced date. */
    isListed: boolean("is_listed").notNull().default(false),
    firstSeenAvailable: date("first_seen_available"),
    detailsFetchedAt: timestamp("details_fetched_at", { withTimezone: true }),
    availabilityCheckedAt: timestamp("availability_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Now: listed + available, newest season first.
    index("shows_now_idx").on(t.isListed, t.isAvailable, t.latestSeasonAirDate),
    index("shows_listed_first_air_idx").on(t.isListed, t.firstAirDate),
    index("shows_next_season_idx").on(t.nextSeasonAirDate).where(sql`${t.nextSeasonAirDate} is not null`),
    index("shows_imdb_idx").on(t.imdbId),
    index("shows_sort_name_idx").on(t.sortName),
  ],
);

export const showGenres = pgTable(
  "show_genres",
  {
    showId: integer("show_id")
      .notNull()
      .references(() => shows.tmdbId, { onDelete: "cascade" }),
    genreId: integer("genre_id")
      .notNull()
      .references(() => tvGenres.id),
  },
  (t) => [primaryKey({ columns: [t.showId, t.genreId] }), index("show_genres_genre_idx").on(t.genreId)],
);

/** Where a show can be watched in the US (same shape as `availability`). */
export const showAvailability = pgTable(
  "show_availability",
  {
    showId: integer("show_id")
      .notNull()
      .references(() => shows.tmdbId, { onDelete: "cascade" }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => providers.id),
    type: text("type").$type<AvailabilityType>().notNull(),
    country: text("country").notNull().default("US"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.showId, t.country, t.providerId, t.type] }),
    index("show_availability_provider_idx").on(t.providerId, t.country),
    check("show_availability_country_valid", sql`${t.country} ~ '^[A-Z]{2}$'`),
  ],
);

/** Show-level scores from MDBList (same columns as `ratings`). */
export const showRatings = pgTable("show_ratings", {
  showId: integer("show_id")
    .primaryKey()
    .references(() => shows.tmdbId, { onDelete: "cascade" }),
  rtCritic: integer("rt_critic"),
  rtCriticCount: integer("rt_critic_count"),
  rtAudience: integer("rt_audience"),
  rtAudienceCount: integer("rt_audience_count"),
  imdbRating: real("imdb_rating"),
  imdbVotes: integer("imdb_votes"),
  metacritic: integer("metacritic"),
  metacriticCount: integer("metacritic_count"),
  letterboxd: real("letterboxd"),
  letterboxdVotes: integer("letterboxd_votes"),
  tmdbScore: integer("tmdb_score"),
  tmdbVotes: integer("tmdb_votes"),
  rtUrl: text("rt_url"), // RT path, e.g. "/tv/severance"
  blankRuns: jsonb("blank_runs").$type<BlankRuns>(), // see `ratings.blankRuns`
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  nextRefreshAt: timestamp("next_refresh_at", { withTimezone: true }),
});

/* ───────────────────────── TV tracking: seasons, episodes, watches, notification settings ─────────────────────────
 * Seasons and episodes are a cache filled lazily (src/sync/tv-seasons.ts) for shows someone tracks or views; the user tables are the
 * truth. Rules and API: PLAN.md → "TV tracking & notifications".
 */

/** One season of a show (season 0 = specials, kept but excluded from progress). */
export const showSeasons = pgTable(
  "show_seasons",
  {
    showId: integer("show_id")
      .notNull()
      .references(() => shows.tmdbId, { onDelete: "cascade" }),
    seasonNumber: integer("season_number").notNull(),
    name: text("name"),
    /** Premiere day (TMDB's season date, else the first episode's). NULL = no date announced. */
    airDate: date("air_date"),
    episodeCount: integer("episode_count"),
    posterPath: text("poster_path"),
    /** When we first saw this season, and when we first saw it WITH a date (NULL until then): "a new season was announced". */
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    datedSeenAt: timestamp("dated_seen_at", { withTimezone: true }),
    /** Seen when the show's seasons were first stored: never announced (no spam about old seasons). */
    baseline: boolean("baseline").notNull().default(false),
    /** When the show's season list was last read (all rows of a show are touched together) / when this season's episodes were last read (NULL = never). */
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    /** When OMDb's IMDb episode ratings of this season were last read (NULL = never). Written only by the OMDb sync (src/sync/omdb.ts). */
    ratingsFetchedAt: timestamp("ratings_fetched_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.showId, t.seasonNumber] })],
);

export const showEpisodes = pgTable(
  "show_episodes",
  {
    showId: integer("show_id")
      .notNull()
      .references(() => shows.tmdbId, { onDelete: "cascade" }),
    seasonNumber: integer("season_number").notNull(),
    episodeNumber: integer("episode_number").notNull(),
    name: text("name"),
    airDate: date("air_date"),
    runtime: integer("runtime"),
    stillPath: text("still_path"),
    /** Truncated to 500 characters to keep the table small. */
    overview: text("overview"),
    /** IMDb's rating of the episode (0–10) and its IMDb id ("tt…"), from OMDb; NULL = unrated / unknown. Written only by the OMDb sync. */
    imdbRating: real("imdb_rating"),
    imdbId: text("imdb_id"),
  },
  (t) => [primaryKey({ columns: [t.showId, t.seasonNumber, t.episodeNumber] }), index("show_episodes_air_idx").on(t.airDate)],
);

/** Episodes a user has watched (no foreign key to the episode cache: a TMDB renumbering must never delete someone's watches). */
export const userEpisodeWatches = pgTable(
  "user_episode_watches",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    showId: integer("show_id").notNull(),
    seasonNumber: integer("season_number").notNull(),
    episodeNumber: integer("episode_number").notNull(),
    watchedAt: timestamp("watched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.showId, t.seasonNumber, t.episodeNumber] }), index("user_episode_watches_show_idx").on(t.showId)],
);

/** A user's rating of one season, quarter stars 1..20 like show ratings. */
export const userSeasonRatings = pgTable(
  "user_season_ratings",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    showId: integer("show_id").notNull(),
    seasonNumber: integer("season_number").notNull(),
    rating: integer("rating").notNull(),
    ratedAt: timestamp("rated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.showId, t.seasonNumber] }), check("user_season_ratings_range", sql`${t.rating} between 1 and 20`)],
);

/**
 * A user's rating and / or review of one episode (quarter stars 1..20; plain text review up to 5,000 characters). One row per user and
 * episode; at least one of the two is set. No foreign key to the episode cache (like `user_episode_watches`). Review visibility works as on
 * `user_titles` (private | friends | public, starting from the user's `default_review_visibility`).
 */
export const userEpisodeRatings = pgTable(
  "user_episode_ratings",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    showId: integer("show_id").notNull(),
    seasonNumber: integer("season_number").notNull(),
    episodeNumber: integer("episode_number").notNull(),
    rating: integer("rating"),
    ratedAt: timestamp("rated_at", { withTimezone: true }),
    review: text("review"),
    reviewVisibility: text("review_visibility").$type<ReviewVisibility>().notNull().default("friends"),
    reviewCreatedAt: timestamp("review_created_at", { withTimezone: true }),
    reviewUpdatedAt: timestamp("review_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.showId, t.seasonNumber, t.episodeNumber] }),
    index("user_episode_ratings_ep_idx").on(t.showId, t.seasonNumber, t.episodeNumber),
    check("user_episode_ratings_range", sql`${t.rating} is null or (${t.rating} between 1 and 20)`),
    check("user_episode_ratings_review_len", sql`${t.review} is null or char_length(${t.review}) between 1 and 5000`),
    check("user_episode_ratings_visibility", sql`${t.reviewVisibility} in ('private','friends','public')`),
    check("user_episode_ratings_not_empty", sql`${t.rating} is not null or ${t.review} is not null`),
  ],
);

/** A user's review of one season (its stars live in `user_season_ratings`). Plain text, same visibility rules as the other reviews. */
export const userSeasonReviews = pgTable(
  "user_season_reviews",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    showId: integer("show_id").notNull(),
    seasonNumber: integer("season_number").notNull(),
    review: text("review").notNull(),
    reviewVisibility: text("review_visibility").$type<ReviewVisibility>().notNull().default("friends"),
    reviewCreatedAt: timestamp("review_created_at", { withTimezone: true }).notNull().defaultNow(),
    reviewUpdatedAt: timestamp("review_updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.showId, t.seasonNumber] }),
    index("user_season_reviews_season_idx").on(t.showId, t.seasonNumber),
    check("user_season_reviews_len", sql`char_length(${t.review}) between 1 and 5000`),
    check("user_season_reviews_visibility", sql`${t.reviewVisibility} in ('private','friends','public')`),
  ],
);

/** Global notification settings: one row per user and type the user changed (absent = on). */
export const notificationPrefs = pgTable(
  "notification_prefs",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").$type<NotificationType>().notNull(),
    enabled: boolean("enabled").notNull(),
    /** The Push channel of this type (default on): `enabled` = In-app (the bell), `push_enabled` = push. Push is only sent when BOTH are on (and the user's global push switch, `user_settings.push_enabled`). Keeps its value while In-app is off, so switching In-app back on restores the choice. */
    pushEnabled: boolean("push_enabled").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.type] })],
);

/**
 * Web Push subscriptions: one row per browser / device a user switched push on for (several per user). The endpoint and keys are secrets of the
 * push service handshake: only the owner's server-side code reads them, they are never sent to a browser (the settings list shows `label` only).
 * A 404 / 410 from the push service deletes the row; repeated other failures back the device off (`failureCount`, see push-delivery.ts).
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** "iPhone · Safari", "Chrome on Mac": derived from the User-Agent when subscribing (never the raw header). */
    label: text("label").notNull().default("Browser"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    failureCount: integer("failure_count").notNull().default(0),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_unique").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

export type TitleNotifyMode = "all" | "seasons" | "off";
/** Per-title override of what a show alerts about (absent = the shelf's default): all drops / new seasons only / nothing. */
export const titleNotify = pgTable(
  "title_notify",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    mediaType: text("media_type").$type<MediaType>().notNull(),
    tmdbId: integer("tmdb_id").notNull(),
    mode: text("mode").$type<TitleNotifyMode>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.mediaType, t.tmdbId] }), check("title_notify_mode_valid", sql`${t.mode} in ('all','seasons','off')`)],
);

/**
 * "Leaving soon": when a title leaves a streaming service in the US (Streaming Availability API `changes`, `change_type=expiring`; see
 * src/sync/departures.ts). Only titles somebody has on Want to watch / Watching are kept. `tmdb_id` is any TMDB id (no foreign key, like `user_titles`).
 * `leaving_on` = the last day on the service, the New York date of the API's timestamp (`expires_at`); `last_seen_at` = the last sweep that still reported
 * it (a renewed title stops being reported, and the notifier only trusts rows seen in the latest complete sweep). `season` is NULL for the whole title
 * (v1: shows are show-level only). One row per (title, service, season), so the same title leaving Netflix twice keeps the latest date. Rows are deleted
 * once `leaving_on` has passed (src/sync/retention.ts).
 */
export const titleDepartures = pgTable(
  "title_departures",
  {
    mediaType: text("media_type").$type<MediaType>().notNull(),
    tmdbId: integer("tmdb_id").notNull(),
    /** OUR service key ("netflix", "prime-video"). */
    serviceKey: text("service_key").notNull(),
    /** flatrate | free */
    optionType: text("option_type").notNull(),
    season: integer("season"),
    /** The country whose service it leaves (Streaming Availability `country`); the notifier only tells people in that country. */
    country: text("country").notNull().default("US"),
    leavingOn: date("leaving_on", { mode: "string" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("title_departures_unique").on(t.mediaType, t.tmdbId, t.country, t.serviceKey, sql`coalesce(${t.season}, 0)`),
    index("title_departures_leaving_idx").on(t.leavingOn),
  ],
);

/**
 * Where and when a title can be watched, per country (docs/country-plan.md). One row per (media type, TMDB id, country); everything about the
 * title itself stays on `movies` / `shows`. A title with no row for a country is simply not listed there.
 *
 * Until the cleanup step the US row of every title is kept equal to the legacy `movies` / `shows` columns by database triggers
 * (migration 0035: `title_country_from_movie` / `_from_show`); other countries are written by the sync (src/sync/country-rows.ts).
 * No foreign key (one table for two media types): a trigger on `movies` / `shows` deletes the rows with the title.
 *
 * Dates: `theatrical_date`, `in_theaters*` and `upcoming_theatrical_date` are strictly this country's own TMDB dates. `digital_date`,
 * `physical_date`, `first_release_date`, `home_release_date` and `upcoming_home_date` fall back to the reference country's value when this
 * country has none; `home_date_fallback` / `upcoming_home_fallback` say so, and the UI marks those dates (a US user never sees a marker).
 */
export const titleCountry = pgTable(
  "title_country",
  {
    mediaType: text("media_type").$type<MediaType>().notNull(),
    tmdbId: integer("tmdb_id").notNull(),
    country: text("country").notNull(),
    /** On at least one service (stream / free / rent / buy) in this country; movies: not a pre-order. */
    isAvailable: boolean("is_available").notNull().default(false),
    /** Passes the junk filter for this country (its availability and anchor date; votes, runtime and adult are global). */
    isListed: boolean("is_listed").notNull().default(false),
    /** The first day our sync saw it available here (NULL while the country was being bootstrapped). */
    firstSeenAvailable: date("first_seen_available"),
    /** "R", "14A", "TV-MA": from TMDB's release_dates / content_ratings for this country. */
    certification: text("certification"),
    theatricalDate: date("theatrical_date"),
    digitalDate: date("digital_date"),
    physicalDate: date("physical_date"),
    firstReleaseDate: date("first_release_date"),
    homeReleaseDate: date("home_release_date"),
    /** `home_release_date` came from the reference country's dates because this country has none (shown with a marker). */
    homeDateFallback: boolean("home_date_fallback").notNull().default(false),
    inTheaters: boolean("in_theaters").notNull().default(false),
    inTheatersSince: date("in_theaters_since"),
    inTheatersCheckedAt: timestamp("in_theaters_checked_at", { withTimezone: true }),
    upcomingTheatricalDate: date("upcoming_theatrical_date"),
    upcomingHomeDate: date("upcoming_home_date"),
    upcomingHomeService: text("upcoming_home_service"),
    /** `upcoming_home_date` is the reference country's announced date (this country has none). */
    upcomingHomeFallback: boolean("upcoming_home_fallback").notNull().default(false),
    upcomingCheckedAt: timestamp("upcoming_checked_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.mediaType, t.tmdbId, t.country] }),
    index("title_country_listed_home_idx").on(t.country, t.mediaType, t.isListed, t.homeReleaseDate),
    index("title_country_listed_released_idx").on(t.country, t.mediaType, t.isListed, t.firstReleaseDate),
    index("title_country_listed_available_idx").on(t.country, t.mediaType, t.isListed, t.isAvailable),
    index("title_country_theaters_idx").on(t.country, t.mediaType, t.inTheaters, t.theatricalDate),
    index("title_country_upcoming_theatrical_idx").on(t.country, t.upcomingTheatricalDate).where(sql`${t.upcomingTheatricalDate} is not null`),
    index("title_country_upcoming_home_idx").on(t.country, t.upcomingHomeDate).where(sql`${t.upcomingHomeDate} is not null`),
    check("title_country_country_valid", sql`${t.country} ~ '^[A-Z]{2}$'`),
    check("title_country_media_valid", sql`${t.mediaType} in ('movie','tv')`),
  ],
);
