CREATE TABLE "app_link_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"secret_hash" text NOT NULL,
	"ip_hash" text NOT NULL,
	"device" text DEFAULT 'device' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"approved_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"last_polled_at" timestamp with time zone,
	CONSTRAINT "app_link_codes_status_valid" CHECK ("app_link_codes"."status" in ('pending','approved','consumed')),
	CONSTRAINT "app_link_codes_approved_has_user" CHECK ("app_link_codes"."status" = 'pending' or "app_link_codes"."user_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "app_link_codes" ADD CONSTRAINT "app_link_codes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_link_codes_code_unique" ON "app_link_codes" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "app_link_codes_secret_unique" ON "app_link_codes" USING btree ("secret_hash");--> statement-breakpoint
CREATE INDEX "app_link_codes_ip_idx" ON "app_link_codes" USING btree ("ip_hash","created_at");