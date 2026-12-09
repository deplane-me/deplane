CREATE TABLE "invite_flights" (
	"invite_id" uuid NOT NULL,
	"share_source" text NOT NULL,
	"share_leg_id" uuid NOT NULL,
	"share_flight_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "invite_flights_invite_id_share_leg_id_pk" PRIMARY KEY("invite_id","share_leg_id")
);
--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "for_friend" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "friend_name" text;--> statement-breakpoint
ALTER TABLE "invite_flights" ADD CONSTRAINT "invite_flights_invite_id_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invites"("id") ON DELETE cascade ON UPDATE no action;