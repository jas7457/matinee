ALTER TABLE "saved_views" DROP CONSTRAINT "saved_views_scope_valid";--> statement-breakpoint
ALTER TABLE "saved_views" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_views" ADD COLUMN "seen_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_views" ADD COLUMN "visibility" text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_visibility_valid" CHECK ("saved_views"."visibility" in ('private','friends','link','public'));--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_scope_valid" CHECK ("saved_views"."scope" in ('home','theaters','tv'));