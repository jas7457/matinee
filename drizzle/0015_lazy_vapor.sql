CREATE TABLE "list_collaborators" (
	"list_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_collaborators_list_id_user_id_pk" PRIMARY KEY("list_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "list_items" (
	"list_id" uuid NOT NULL,
	"media_type" text DEFAULT 'movie' NOT NULL,
	"tmdb_id" integer NOT NULL,
	"position" integer NOT NULL,
	"note" text,
	"added_by" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_items_list_id_media_type_tmdb_id_pk" PRIMARY KEY("list_id","media_type","tmdb_id"),
	CONSTRAINT "list_items_media_type_valid" CHECK ("list_items"."media_type" in ('movie','tv')),
	CONSTRAINT "list_items_note_len" CHECK ("list_items"."note" is null or char_length("list_items"."note") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"ranked" boolean DEFAULT false NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"collaborative" boolean DEFAULT false NOT NULL,
	"share_token" text NOT NULL,
	"cover_movie_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lists_name_len" CHECK (char_length("lists"."name") between 1 and 80),
	CONSTRAINT "lists_description_len" CHECK (char_length("lists"."description") <= 1000),
	CONSTRAINT "lists_visibility_valid" CHECK ("lists"."visibility" in ('private','link','friends','public'))
);
--> statement-breakpoint
ALTER TABLE "list_collaborators" ADD CONSTRAINT "list_collaborators_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_collaborators" ADD CONSTRAINT "list_collaborators_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "list_collaborators_user_idx" ON "list_collaborators" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "list_items_order_idx" ON "list_items" USING btree ("list_id","position");--> statement-breakpoint
CREATE INDEX "list_items_title_idx" ON "list_items" USING btree ("media_type","tmdb_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lists_slug_unique" ON "lists" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "lists_owner_idx" ON "lists" USING btree ("owner_id","updated_at");