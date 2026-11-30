CREATE TABLE "title_country" (
	"media_type" text NOT NULL,
	"tmdb_id" integer NOT NULL,
	"country" text NOT NULL,
	"is_available" boolean DEFAULT false NOT NULL,
	"is_listed" boolean DEFAULT false NOT NULL,
	"first_seen_available" date,
	"certification" text,
	"theatrical_date" date,
	"digital_date" date,
	"physical_date" date,
	"first_release_date" date,
	"home_release_date" date,
	"home_date_fallback" boolean DEFAULT false NOT NULL,
	"in_theaters" boolean DEFAULT false NOT NULL,
	"in_theaters_since" date,
	"in_theaters_checked_at" timestamp with time zone,
	"upcoming_theatrical_date" date,
	"upcoming_home_date" date,
	"upcoming_home_service" text,
	"upcoming_home_fallback" boolean DEFAULT false NOT NULL,
	"upcoming_checked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_country_media_type_tmdb_id_country_pk" PRIMARY KEY("media_type","tmdb_id","country"),
	CONSTRAINT "title_country_country_valid" CHECK ("title_country"."country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "title_country_media_valid" CHECK ("title_country"."media_type" in ('movie','tv'))
);
--> statement-breakpoint
ALTER TABLE "availability" ADD COLUMN "country" text DEFAULT 'US' NOT NULL;
--> statement-breakpoint
ALTER TABLE "show_availability" ADD COLUMN "country" text DEFAULT 'US' NOT NULL;
--> statement-breakpoint
ALTER TABLE "title_departures" ADD COLUMN "country" text DEFAULT 'US' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "country" text;
--> statement-breakpoint
ALTER TABLE "watch_links" ADD COLUMN "country" text DEFAULT 'US' NOT NULL;
--> statement-breakpoint
DROP INDEX "availability_provider_idx";
--> statement-breakpoint
DROP INDEX "show_availability_provider_idx";
--> statement-breakpoint
DROP INDEX "title_departures_unique";
--> statement-breakpoint
ALTER TABLE "availability" DROP CONSTRAINT "availability_movie_id_provider_id_type_pk";
--> statement-breakpoint
ALTER TABLE "show_availability" DROP CONSTRAINT "show_availability_show_id_provider_id_type_pk";
--> statement-breakpoint
ALTER TABLE "watch_links" DROP CONSTRAINT "watch_links_movie_id_service_key_type_pk";
--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_movie_id_country_provider_id_type_pk" PRIMARY KEY("movie_id","country","provider_id","type");
--> statement-breakpoint
ALTER TABLE "show_availability" ADD CONSTRAINT "show_availability_show_id_country_provider_id_type_pk" PRIMARY KEY("show_id","country","provider_id","type");
--> statement-breakpoint
ALTER TABLE "watch_links" ADD CONSTRAINT "watch_links_movie_id_country_service_key_type_pk" PRIMARY KEY("movie_id","country","service_key","type");
--> statement-breakpoint
CREATE INDEX "title_country_listed_home_idx" ON "title_country" USING btree ("country","media_type","is_listed","home_release_date");
--> statement-breakpoint
CREATE INDEX "title_country_listed_released_idx" ON "title_country" USING btree ("country","media_type","is_listed","first_release_date");
--> statement-breakpoint
CREATE INDEX "title_country_listed_available_idx" ON "title_country" USING btree ("country","media_type","is_listed","is_available");
--> statement-breakpoint
CREATE INDEX "title_country_theaters_idx" ON "title_country" USING btree ("country","media_type","in_theaters","theatrical_date");
--> statement-breakpoint
CREATE INDEX "title_country_upcoming_theatrical_idx" ON "title_country" USING btree ("country","upcoming_theatrical_date") WHERE "title_country"."upcoming_theatrical_date" is not null;
--> statement-breakpoint
CREATE INDEX "title_country_upcoming_home_idx" ON "title_country" USING btree ("country","upcoming_home_date") WHERE "title_country"."upcoming_home_date" is not null;
--> statement-breakpoint
CREATE INDEX "availability_provider_idx" ON "availability" USING btree ("provider_id","country");
--> statement-breakpoint
CREATE INDEX "show_availability_provider_idx" ON "show_availability" USING btree ("provider_id","country");
--> statement-breakpoint
CREATE UNIQUE INDEX "title_departures_unique" ON "title_departures" USING btree ("media_type","tmdb_id","country","service_key",coalesce("season", 0));
--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_country_valid" CHECK ("availability"."country" ~ '^[A-Z]{2}$');
--> statement-breakpoint
ALTER TABLE "show_availability" ADD CONSTRAINT "show_availability_country_valid" CHECK ("show_availability"."country" ~ '^[A-Z]{2}$');
--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_country_valid" CHECK ("user_settings"."country" is null or "user_settings"."country" ~ '^[A-Z]{2}$');
--> statement-breakpoint
ALTER TABLE "watch_links" ADD CONSTRAINT "watch_links_country_valid" CHECK ("watch_links"."country" ~ '^[A-Z]{2}$');
--> statement-breakpoint
-- Backfill: the US row of every title (the legacy columns are the truth until the cleanup step).
INSERT INTO "title_country" ("media_type", "tmdb_id", "country", "is_available", "is_listed", "first_seen_available", "theatrical_date", "digital_date", "physical_date", "first_release_date", "home_release_date", "in_theaters", "in_theaters_since", "in_theaters_checked_at", "upcoming_theatrical_date", "upcoming_home_date", "upcoming_home_service", "upcoming_checked_at")
SELECT 'movie', "tmdb_id", 'US', "is_available", "is_listed", "first_seen_available", "us_theatrical_date", "us_digital_date", "us_physical_date", "first_us_release_date", "home_release_date", "in_theaters", "in_theaters_since", "in_theaters_checked_at", "upcoming_theatrical_date", "upcoming_home_date", "upcoming_home_service", "upcoming_checked_at"
FROM "movies"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "title_country" ("media_type", "tmdb_id", "country", "is_available", "is_listed", "first_seen_available", "certification")
SELECT 'tv', "tmdb_id", 'US', "is_available", "is_listed", "first_seen_available", "content_rating"
FROM "shows"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION title_country_from_movie() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO title_country (media_type, tmdb_id, country, is_available, is_listed, first_seen_available, theatrical_date, digital_date, physical_date, first_release_date, home_release_date, home_date_fallback, in_theaters, in_theaters_since, in_theaters_checked_at, upcoming_theatrical_date, upcoming_home_date, upcoming_home_service, upcoming_home_fallback, upcoming_checked_at, updated_at)
  VALUES ('movie', NEW.tmdb_id, 'US', NEW.is_available, NEW.is_listed, NEW.first_seen_available, NEW.us_theatrical_date, NEW.us_digital_date, NEW.us_physical_date, NEW.first_us_release_date, NEW.home_release_date, false, NEW.in_theaters, NEW.in_theaters_since, NEW.in_theaters_checked_at, NEW.upcoming_theatrical_date, NEW.upcoming_home_date, NEW.upcoming_home_service, false, NEW.upcoming_checked_at, now())
  ON CONFLICT (media_type, tmdb_id, country) DO UPDATE SET
    is_available = EXCLUDED.is_available, is_listed = EXCLUDED.is_listed, first_seen_available = EXCLUDED.first_seen_available,
    theatrical_date = EXCLUDED.theatrical_date, digital_date = EXCLUDED.digital_date, physical_date = EXCLUDED.physical_date,
    first_release_date = EXCLUDED.first_release_date, home_release_date = EXCLUDED.home_release_date, home_date_fallback = false,
    in_theaters = EXCLUDED.in_theaters, in_theaters_since = EXCLUDED.in_theaters_since, in_theaters_checked_at = EXCLUDED.in_theaters_checked_at,
    upcoming_theatrical_date = EXCLUDED.upcoming_theatrical_date, upcoming_home_date = EXCLUDED.upcoming_home_date,
    upcoming_home_service = EXCLUDED.upcoming_home_service, upcoming_home_fallback = false, upcoming_checked_at = EXCLUDED.upcoming_checked_at, updated_at = now();
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION title_country_from_show() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO title_country (media_type, tmdb_id, country, is_available, is_listed, first_seen_available, certification, updated_at)
  VALUES ('tv', NEW.tmdb_id, 'US', NEW.is_available, NEW.is_listed, NEW.first_seen_available, NEW.content_rating, now())
  ON CONFLICT (media_type, tmdb_id, country) DO UPDATE SET
    is_available = EXCLUDED.is_available, is_listed = EXCLUDED.is_listed, first_seen_available = EXCLUDED.first_seen_available,
    certification = EXCLUDED.certification, updated_at = now();
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION title_country_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM title_country WHERE media_type = TG_ARGV[0] AND tmdb_id = OLD.tmdb_id;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER title_country_movie_sync AFTER INSERT OR UPDATE ON "movies" FOR EACH ROW EXECUTE FUNCTION title_country_from_movie();
--> statement-breakpoint
CREATE TRIGGER title_country_show_sync AFTER INSERT OR UPDATE ON "shows" FOR EACH ROW EXECUTE FUNCTION title_country_from_show();
--> statement-breakpoint
CREATE TRIGGER title_country_movie_delete AFTER DELETE ON "movies" FOR EACH ROW EXECUTE FUNCTION title_country_delete('movie');
--> statement-breakpoint
CREATE TRIGGER title_country_show_delete AFTER DELETE ON "shows" FOR EACH ROW EXECUTE FUNCTION title_country_delete('tv');
