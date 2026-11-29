-- Additive and idempotent ("Not interested", src/lib/not-interested.ts). IF NOT EXISTS so it is a no-op on a database that already has the
-- table (it was first applied as 0025 before a rebase renumbered it).
CREATE TABLE IF NOT EXISTS "user_not_interested" (
	"user_id" text NOT NULL,
	"media_type" text DEFAULT 'movie' NOT NULL,
	"tmdb_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_not_interested_user_id_media_type_tmdb_id_pk" PRIMARY KEY("user_id","media_type","tmdb_id"),
	CONSTRAINT "user_not_interested_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "user_not_interested_media_type_valid" CHECK ("user_not_interested"."media_type" in ('movie','tv'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_not_interested_recent_idx" ON "user_not_interested" USING btree ("user_id","created_at");
