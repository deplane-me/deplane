CREATE TABLE "iroh_identity" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"secret_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iroh_identity_one_row" CHECK ("iroh_identity"."id" = 1)
);
