CREATE TABLE "notification_prefs" (
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_prefs_user_id_type_pk" PRIMARY KEY("user_id","type")
);
--> statement-breakpoint
CREATE TABLE "show_episodes" (
	"show_id" integer NOT NULL,
	"season_number" integer NOT NULL,
	"episode_number" integer NOT NULL,
	"name" text,
	"air_date" date,
	"runtime" integer,
	"still_path" text,
	"overview" text,
	CONSTRAINT "show_episodes_show_id_season_number_episode_number_pk" PRIMARY KEY("show_id","season_number","episode_number")
);
--> statement-breakpoint
CREATE TABLE "show_seasons" (
	"show_id" integer NOT NULL,
	"season_number" integer NOT NULL,
	"name" text,
	"air_date" date,
	"episode_count" integer,
	"poster_path" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dated_seen_at" timestamp with time zone,
	"baseline" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fetched_at" timestamp with time zone,
	CONSTRAINT "show_seasons_show_id_season_number_pk" PRIMARY KEY("show_id","season_number")
);
--> statement-breakpoint
CREATE TABLE "title_notify" (
	"user_id" text NOT NULL,
	"media_type" text NOT NULL,
	"tmdb_id" integer NOT NULL,
	"mode" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_notify_user_id_media_type_tmdb_id_pk" PRIMARY KEY("user_id","media_type","tmdb_id"),
	CONSTRAINT "title_notify_mode_valid" CHECK ("title_notify"."mode" in ('all','seasons','off'))
);
--> statement-breakpoint
CREATE TABLE "user_episode_watches" (
	"user_id" text NOT NULL,
	"show_id" integer NOT NULL,
	"season_number" integer NOT NULL,
	"episode_number" integer NOT NULL,
	"watched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_episode_watches_user_id_show_id_season_number_episode_number_pk" PRIMARY KEY("user_id","show_id","season_number","episode_number")
);
--> statement-breakpoint
CREATE TABLE "user_season_ratings" (
	"user_id" text NOT NULL,
	"show_id" integer NOT NULL,
	"season_number" integer NOT NULL,
	"rating" integer NOT NULL,
	"rated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_season_ratings_user_id_show_id_season_number_pk" PRIMARY KEY("user_id","show_id","season_number"),
	CONSTRAINT "user_season_ratings_range" CHECK ("user_season_ratings"."rating" between 1 and 20)
);
--> statement-breakpoint
DROP INDEX "notifications_unique";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "dedupe_key" text;--> statement-breakpoint
ALTER TABLE "notification_prefs" ADD CONSTRAINT "notification_prefs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_episodes" ADD CONSTRAINT "show_episodes_show_id_shows_tmdb_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_seasons" ADD CONSTRAINT "show_seasons_show_id_shows_tmdb_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("tmdb_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_notify" ADD CONSTRAINT "title_notify_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_episode_watches" ADD CONSTRAINT "user_episode_watches_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_season_ratings" ADD CONSTRAINT "user_season_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "show_episodes_air_idx" ON "show_episodes" USING btree ("air_date");--> statement-breakpoint
CREATE INDEX "user_episode_watches_show_idx" ON "user_episode_watches" USING btree ("show_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_unique_keyed" ON "notifications" USING btree ("user_id","type","media_type","tmdb_id","dedupe_key") WHERE "notifications"."dedupe_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_unique" ON "notifications" USING btree ("user_id","type","media_type","tmdb_id") WHERE "notifications"."dedupe_key" is null;