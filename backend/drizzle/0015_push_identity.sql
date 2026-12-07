CREATE TABLE "push_identity" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"secret_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_identity_one_row" CHECK ("push_identity"."id" = 1)
);
