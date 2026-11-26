CREATE TABLE "show_availability" (
	"show_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"type" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "show_availability_show_id_provider_id_type_pk" PRIMARY KEY("show_id","provider_id","type")
);
--> statement-breakpoint
CREATE TABLE "show_genres" (
	"show_id" integer NOT NULL,
	"genre_id" integer NOT NULL,
	CONSTRAINT "show_genres_show_id_genre_id_pk" PRIMARY KEY("show_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "show_ratings" (
	"show_id" integer PRIMARY KEY NOT NULL,
	"rt_critic" integer,
	"rt_critic_count" integer,
	"rt_audience" integer,
	"rt_audience_count" integer,
	"imdb_rating" real,
	"imdb_votes" integer,
	"metacritic" integer,
	"metacritic_count" integer,
	"letterboxd" real,
	"letterboxd_votes" integer,
	"tmdb_score" integer,
	"tmdb_votes" integer,
	"rt_url" text,
	"fetched_at" timestamp with time zone,
	"next_refresh_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shows" (
	"tmdb_id" integer PRIMARY KEY NOT NULL,
	"imdb_id" text,
	"name" text NOT NULL,
	"sort_name" text NOT NULL,
	"original_name" text,
	"original_language" text,
	"overview" text,
	"tagline" text,
	"first_air_date" date,
	"last_air_date" date,
	"status" text,
	"type" text,
	"number_of_seasons" integer,
	"number_of_episodes" integer,
	"episode_run_time" integer,
	"content_rating" text,
	"networks" jsonb,
	"created_by" jsonb,
	"origin_country" jsonb,
	"seasons" jsonb,
	"poster_path" text,
	"backdrop_path" text,
	"poster_color" text,
	"poster_palette" jsonb,
	"trailer_key" text,
	"recommended_ids" jsonb,
	"tmdb_popularity" real,
	"tmdb_vote_average" real,
	"tmdb_vote_count" integer,
	"adult" boolean DEFAULT false NOT NULL,
	"latest_season_number" integer,
	"latest_season_air_date" date,
	"next_season_number" integer,
	"next_season_air_date" date,
	"next_episode_air_date" date,
	"is_available" boolean DEFAULT false NOT NULL,
	"is_listed" boolean DEFAULT false NOT NULL,
	"first_seen_available" date,
	"details_fetched_at" timestamp with time zone,
	"availability_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tv_genres" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "show_availability" ADD CONSTRAINT "show_availability_show_id_shows_tmdb_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_availability" ADD CONSTRAINT "show_availability_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_genres" ADD CONSTRAINT "show_genres_show_id_shows_tmdb_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_genres" ADD CONSTRAINT "show_genres_genre_id_tv_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "public"."tv_genres"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_ratings" ADD CONSTRAINT "show_ratings_show_id_shows_tmdb_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "show_availability_provider_idx" ON "show_availability" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "show_genres_genre_idx" ON "show_genres" USING btree ("genre_id");--> statement-breakpoint
CREATE INDEX "shows_now_idx" ON "shows" USING btree ("is_listed","is_available","latest_season_air_date");--> statement-breakpoint
CREATE INDEX "shows_listed_first_air_idx" ON "shows" USING btree ("is_listed","first_air_date");--> statement-breakpoint
CREATE INDEX "shows_next_season_idx" ON "shows" USING btree ("next_season_air_date") WHERE "shows"."next_season_air_date" is not null;--> statement-breakpoint
CREATE INDEX "shows_imdb_idx" ON "shows" USING btree ("imdb_id");--> statement-breakpoint
CREATE INDEX "shows_sort_name_idx" ON "shows" USING btree ("sort_name");--> statement-breakpoint
INSERT INTO "tv_genres" ("id", "name") VALUES (10759, 'Action & Adventure'), (16, 'Animation'), (35, 'Comedy'), (80, 'Crime'), (99, 'Documentary'), (18, 'Drama'), (10751, 'Family'), (10762, 'Kids'), (9648, 'Mystery'), (10763, 'News'), (10764, 'Reality'), (10765, 'Sci-Fi & Fantasy'), (10766, 'Soap'), (10767, 'Talk'), (10768, 'War & Politics'), (37, 'Western') ON CONFLICT ("id") DO NOTHING;
