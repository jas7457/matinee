CREATE TABLE "title_departures" (
	"media_type" text NOT NULL,
	"tmdb_id" integer NOT NULL,
	"service_key" text NOT NULL,
	"option_type" text NOT NULL,
	"season" integer,
	"leaving_on" date NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "title_departures_unique" ON "title_departures" USING btree ("media_type","tmdb_id","service_key",coalesce("season", 0));--> statement-breakpoint
CREATE INDEX "title_departures_leaving_idx" ON "title_departures" USING btree ("leaving_on");