CREATE TABLE "user_episode_ratings" (
	"user_id" text NOT NULL,
	"show_id" integer NOT NULL,
	"season_number" integer NOT NULL,
	"episode_number" integer NOT NULL,
	"rating" integer,
	"rated_at" timestamp with time zone,
	"review" text,
	"review_visibility" text DEFAULT 'friends' NOT NULL,
	"review_created_at" timestamp with time zone,
	"review_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_episode_ratings_user_id_show_id_season_number_episode_number_pk" PRIMARY KEY("user_id","show_id","season_number","episode_number"),
	CONSTRAINT "user_episode_ratings_range" CHECK ("user_episode_ratings"."rating" is null or ("user_episode_ratings"."rating" between 1 and 20)),
	CONSTRAINT "user_episode_ratings_review_len" CHECK ("user_episode_ratings"."review" is null or char_length("user_episode_ratings"."review") between 1 and 5000),
	CONSTRAINT "user_episode_ratings_visibility" CHECK ("user_episode_ratings"."review_visibility" in ('private','friends','public')),
	CONSTRAINT "user_episode_ratings_not_empty" CHECK ("user_episode_ratings"."rating" is not null or "user_episode_ratings"."review" is not null)
);
--> statement-breakpoint
CREATE TABLE "user_season_reviews" (
	"user_id" text NOT NULL,
	"show_id" integer NOT NULL,
	"season_number" integer NOT NULL,
	"review" text NOT NULL,
	"review_visibility" text DEFAULT 'friends' NOT NULL,
	"review_created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"review_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_season_reviews_user_id_show_id_season_number_pk" PRIMARY KEY("user_id","show_id","season_number"),
	CONSTRAINT "user_season_reviews_len" CHECK (char_length("user_season_reviews"."review") between 1 and 5000),
	CONSTRAINT "user_season_reviews_visibility" CHECK ("user_season_reviews"."review_visibility" in ('private','friends','public'))
);
--> statement-breakpoint
ALTER TABLE "user_episode_ratings" ADD CONSTRAINT "user_episode_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_season_reviews" ADD CONSTRAINT "user_season_reviews_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_episode_ratings_ep_idx" ON "user_episode_ratings" USING btree ("show_id","season_number","episode_number");--> statement-breakpoint
CREATE INDEX "user_season_reviews_season_idx" ON "user_season_reviews" USING btree ("show_id","season_number");