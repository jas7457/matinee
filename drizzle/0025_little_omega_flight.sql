CREATE TABLE "list_invites" (
	"list_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"invited_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_invites_list_id_user_id_pk" PRIMARY KEY("list_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "lists" DROP CONSTRAINT "lists_visibility_valid";--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "list_invites_user_idx" ON "list_invites" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_visibility_valid" CHECK ("lists"."visibility" in ('private','invited','link','friends','public'));