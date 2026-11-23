CREATE TABLE "watch_links" (
	"movie_id" integer NOT NULL,
	"service_key" text NOT NULL,
	"type" text NOT NULL,
	"link" text NOT NULL,
	"video_link" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watch_links_movie_id_service_key_type_pk" PRIMARY KEY("movie_id","service_key","type")
);
--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "links_fetched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "links_next_refresh_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "watch_links" ADD CONSTRAINT "watch_links_movie_id_movies_tmdb_id_fk" FOREIGN KEY ("movie_id") REFERENCES "public"."movies"("tmdb_id") ON DELETE cascade ON UPDATE no action;