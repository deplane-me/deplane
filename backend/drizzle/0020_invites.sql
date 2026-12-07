CREATE TABLE "followed_flights" (
	"user_id" uuid NOT NULL,
	"leg_id" uuid NOT NULL,
	"data_source" text NOT NULL,
	"shared_by" uuid NOT NULL,
	"invite_id" uuid,
	"followed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "followed_flights_user_id_leg_id_pk" PRIMARY KEY("user_id","leg_id")
);
--> statement-breakpoint
CREATE TABLE "invite_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invite_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"redeemed_at" timestamp with time zone NOT NULL,
	"new_user" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" text NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"max_uses" integer NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"share_source" text,
	"share_leg_id" uuid,
	"share_flight_id" text,
	CONSTRAINT "invites_codeHash_unique" UNIQUE("code_hash"),
	CONSTRAINT "invites_kind" CHECK ("invites"."kind" in ('invite', 'share', 'device'))
);
--> statement-breakpoint
ALTER TABLE "followed_flights" ADD CONSTRAINT "followed_flights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "followed_flights" ADD CONSTRAINT "followed_flights_shared_by_users_id_fk" FOREIGN KEY ("shared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "followed_flights" ADD CONSTRAINT "followed_flights_invite_id_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "followed_flights" ADD CONSTRAINT "followed_flights_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_redemptions" ADD CONSTRAINT "invite_redemptions_invite_id_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_redemptions" ADD CONSTRAINT "invite_redemptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "followed_flights_leg_id_index" ON "followed_flights" USING btree ("leg_id");--> statement-breakpoint
CREATE INDEX "followed_flights_invite_id_index" ON "followed_flights" USING btree ("invite_id");--> statement-breakpoint
CREATE INDEX "invite_redemptions_invite_id_index" ON "invite_redemptions" USING btree ("invite_id");--> statement-breakpoint
CREATE INDEX "invites_created_by_index" ON "invites" USING btree ("created_by");