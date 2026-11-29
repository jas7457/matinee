-- Additive and idempotent ("Not interested" exact Undo + retention lookup index, src/lib/not-interested.ts). IF NOT EXISTS because it was first
-- applied as 0028 before a rebase renumbered it (the production database already has these columns and the index).
ALTER TABLE "user_not_interested" ADD COLUMN IF NOT EXISTS "had_shelf" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_not_interested" ADD COLUMN IF NOT EXISTS "prev_added_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_not_interested" ADD COLUMN IF NOT EXISTS "prev_status_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_not_interested" ADD COLUMN IF NOT EXISTS "prev_available_at_add" boolean;--> statement-breakpoint
ALTER TABLE "user_not_interested" ADD COLUMN IF NOT EXISTS "prev_notified_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_not_interested_title_idx" ON "user_not_interested" USING btree ("media_type","tmdb_id");
