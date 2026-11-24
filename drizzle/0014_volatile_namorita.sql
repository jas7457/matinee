ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "friends_visibility" text DEFAULT 'friends' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_friends_visibility_valid') THEN
    ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_friends_visibility_valid" CHECK ("user_settings"."friends_visibility" in ('private','friends','public'));
  END IF;
END $$;
