CREATE TABLE "availability" (
	"movie_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"type" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_movie_id_provider_id_type_pk" PRIMARY KEY("movie_id","provider_id","type")
);
--> statement-breakpoint
CREATE TABLE "genres" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "movie_genres" (
	"movie_id" integer NOT NULL,
	"genre_id" integer NOT NULL,
	CONSTRAINT "movie_genres_movie_id_genre_id_pk" PRIMARY KEY("movie_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "movies" (
	"tmdb_id" integer PRIMARY KEY NOT NULL,
	"imdb_id" text,
	"title" text NOT NULL,
	"sort_title" text NOT NULL,
	"overview" text,
	"poster_path" text,
	"backdrop_path" text,
	"runtime" integer,
	"adult" boolean DEFAULT false NOT NULL,
	"original_language" text,
	"tmdb_popularity" real,
	"tmdb_vote_average" real,
	"tmdb_vote_count" integer,
	"us_theatrical_date" date,
	"us_digital_date" date,
	"us_physical_date" date,
	"first_seen_available" date,
	"home_release_date" date,
	"is_available" boolean DEFAULT false NOT NULL,
	"is_listed" boolean DEFAULT false NOT NULL,
	"details_fetched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "providers" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"logo_path" text,
	"display_priority" integer,
	"service_key" text
);
--> statement-breakpoint
CREATE TABLE "ratings" (
	"movie_id" integer PRIMARY KEY NOT NULL,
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
CREATE TABLE "services" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"logo_path" text,
	"sort_order" integer DEFAULT 1000 NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_movie_id_movies_tmdb_id_fk" FOREIGN KEY ("movie_id") REFERENCES "public"."movies"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movie_genres" ADD CONSTRAINT "movie_genres_movie_id_movies_tmdb_id_fk" FOREIGN KEY ("movie_id") REFERENCES "public"."movies"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movie_genres" ADD CONSTRAINT "movie_genres_genre_id_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "public"."genres"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "providers" ADD CONSTRAINT "providers_service_key_services_key_fk" FOREIGN KEY ("service_key") REFERENCES "public"."services"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_movie_id_movies_tmdb_id_fk" FOREIGN KEY ("movie_id") REFERENCES "public"."movies"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_provider_idx" ON "availability" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "movie_genres_genre_idx" ON "movie_genres" USING btree ("genre_id");--> statement-breakpoint
CREATE INDEX "movies_listed_home_idx" ON "movies" USING btree ("is_listed","home_release_date");--> statement-breakpoint
CREATE INDEX "movies_imdb_idx" ON "movies" USING btree ("imdb_id");