ALTER TABLE "movies" ADD COLUMN "first_us_release_date" date;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "released" text;--> statement-breakpoint
-- Fill the new column for the rows we already have (additive: nothing is changed or removed).
UPDATE "movies" SET "first_us_release_date" = least("us_theatrical_date", "us_digital_date", "us_physical_date");--> statement-breakpoint
CREATE INDEX "movies_listed_released_idx" ON "movies" USING btree ("is_listed","first_us_release_date");