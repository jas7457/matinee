ALTER TABLE "show_episodes" ADD COLUMN "imdb_rating" real;--> statement-breakpoint
ALTER TABLE "show_episodes" ADD COLUMN "imdb_id" text;--> statement-breakpoint
ALTER TABLE "show_seasons" ADD COLUMN "ratings_fetched_at" timestamp with time zone;