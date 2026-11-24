CREATE TABLE "collections" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"poster_path" text,
	"backdrop_path" text,
	"parts" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "collection_id" integer;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "collection_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "movies_collection_idx" ON "movies" USING btree ("collection_id") WHERE "movies"."collection_id" is not null;