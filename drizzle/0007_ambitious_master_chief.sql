CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "user_titles" (
	"user_id" text NOT NULL,
	"media_type" text DEFAULT 'movie' NOT NULL,
	"tmdb_id" integer NOT NULL,
	"status" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"watched_at" timestamp with time zone,
	"available_at_add" boolean DEFAULT false NOT NULL,
	"notified_at" timestamp with time zone,
	"rating" integer,
	"rated_at" timestamp with time zone,
	"review" text,
	"review_visibility" text DEFAULT 'friends' NOT NULL,
	"review_created_at" timestamp with time zone,
	"review_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_titles_user_id_media_type_tmdb_id_pk" PRIMARY KEY("user_id","media_type","tmdb_id"),
	CONSTRAINT "user_titles_rating_range" CHECK ("user_titles"."rating" is null or ("user_titles"."rating" between 1 and 20)),
	CONSTRAINT "user_titles_status_valid" CHECK ("user_titles"."status" in ('want_to_watch','watching','watched')),
	CONSTRAINT "user_titles_media_type_valid" CHECK ("user_titles"."media_type" in ('movie','tv')),
	CONSTRAINT "user_titles_review_len" CHECK ("user_titles"."review" is null or char_length("user_titles"."review") between 1 and 5000),
	CONSTRAINT "user_titles_visibility_valid" CHECK ("user_titles"."review_visibility" in ('private','friends','public'))
);
--> statement-breakpoint
CREATE TABLE "write_limits" (
	"user_id" text NOT NULL,
	"bucket" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "write_limits_user_id_bucket_window_start_pk" PRIMARY KEY("user_id","bucket","window_start")
);
--> statement-breakpoint
-- Keep any existing watchlist rows: they become "want to watch" shelf entries.
INSERT INTO "user_titles" ("user_id", "media_type", "tmdb_id", "status", "added_at", "status_changed_at", "available_at_add", "notified_at")
SELECT "user_id", 'movie', "tmdb_id", 'want_to_watch', "added_at", "added_at", "available_at_add", "notified_at" FROM "watchlist"
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "watchlist" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "watchlist" CASCADE;--> statement-breakpoint
DROP INDEX "notifications_unique";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "media_type" text DEFAULT 'movie' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_titles" ADD CONSTRAINT "user_titles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "write_limits" ADD CONSTRAINT "write_limits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_titles_tmdb_idx" ON "user_titles" USING btree ("media_type","tmdb_id");--> statement-breakpoint
CREATE INDEX "user_titles_shelf_idx" ON "user_titles" USING btree ("user_id","status","status_changed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_unique" ON "notifications" USING btree ("user_id","type","media_type","tmdb_id");