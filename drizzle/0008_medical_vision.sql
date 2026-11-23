ALTER TABLE "movies" ADD COLUMN "in_theaters" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "in_theaters_since" date;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "in_theaters_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "movies_in_theaters_idx" ON "movies" USING btree ("in_theaters","us_theatrical_date");