CREATE TABLE "server_identity" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"server_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "server_identity_one_row" CHECK ("server_identity"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "notify" boolean DEFAULT true NOT NULL;