CREATE TABLE "saved_view_invites" (
	"view_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"invited_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_view_invites_view_id_user_id_pk" PRIMARY KEY("view_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "saved_views" DROP CONSTRAINT "saved_views_visibility_valid";--> statement-breakpoint
ALTER TABLE "saved_view_invites" ADD CONSTRAINT "saved_view_invites_view_id_saved_views_id_fk" FOREIGN KEY ("view_id") REFERENCES "public"."saved_views"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_view_invites" ADD CONSTRAINT "saved_view_invites_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_view_invites_user_idx" ON "saved_view_invites" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_visibility_valid" CHECK ("saved_views"."visibility" in ('private','invited','friends','link','public'));