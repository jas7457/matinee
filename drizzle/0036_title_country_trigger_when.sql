-- The mirror triggers of 0035 ran on EVERY update of a movie / show (a ratings refresh, a links stamp ...) and rewrote the US title_country row
-- each time. Split them: INSERT always mirrors; UPDATE only when one of the mirrored columns actually changed (a WHEN clause cannot read OLD
-- in an INSERT trigger, hence two triggers per table). The functions are unchanged.
DROP TRIGGER IF EXISTS title_country_movie_sync ON "movies";
--> statement-breakpoint
DROP TRIGGER IF EXISTS title_country_show_sync ON "shows";
--> statement-breakpoint
CREATE TRIGGER title_country_movie_insert AFTER INSERT ON "movies" FOR EACH ROW EXECUTE FUNCTION title_country_from_movie();
--> statement-breakpoint
CREATE TRIGGER title_country_movie_update AFTER UPDATE ON "movies" FOR EACH ROW WHEN (
  (OLD.is_available, OLD.is_listed, OLD.first_seen_available, OLD.us_theatrical_date, OLD.us_digital_date, OLD.us_physical_date, OLD.first_us_release_date, OLD.home_release_date, OLD.in_theaters, OLD.in_theaters_since, OLD.in_theaters_checked_at, OLD.upcoming_theatrical_date, OLD.upcoming_home_date, OLD.upcoming_home_service, OLD.upcoming_checked_at)
  IS DISTINCT FROM
  (NEW.is_available, NEW.is_listed, NEW.first_seen_available, NEW.us_theatrical_date, NEW.us_digital_date, NEW.us_physical_date, NEW.first_us_release_date, NEW.home_release_date, NEW.in_theaters, NEW.in_theaters_since, NEW.in_theaters_checked_at, NEW.upcoming_theatrical_date, NEW.upcoming_home_date, NEW.upcoming_home_service, NEW.upcoming_checked_at)
) EXECUTE FUNCTION title_country_from_movie();
--> statement-breakpoint
CREATE TRIGGER title_country_show_insert AFTER INSERT ON "shows" FOR EACH ROW EXECUTE FUNCTION title_country_from_show();
--> statement-breakpoint
CREATE TRIGGER title_country_show_update AFTER UPDATE ON "shows" FOR EACH ROW WHEN (
  (OLD.is_available, OLD.is_listed, OLD.first_seen_available, OLD.content_rating)
  IS DISTINCT FROM
  (NEW.is_available, NEW.is_listed, NEW.first_seen_available, NEW.content_rating)
) EXECUTE FUNCTION title_country_from_show();
