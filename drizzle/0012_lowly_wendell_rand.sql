ALTER TABLE "movies" ADD COLUMN "upcoming_theatrical_date" date;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "upcoming_home_date" date;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "upcoming_home_service" text;--> statement-breakpoint
ALTER TABLE "movies" ADD COLUMN "upcoming_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "movies_upcoming_theatrical_idx" ON "movies" USING btree ("upcoming_theatrical_date") WHERE "movies"."upcoming_theatrical_date" is not null;--> statement-breakpoint
CREATE INDEX "movies_upcoming_home_idx" ON "movies" USING btree ("upcoming_home_date") WHERE "movies"."upcoming_home_date" is not null;