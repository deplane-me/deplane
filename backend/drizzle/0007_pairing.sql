CREATE TABLE "pairing_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" text NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"created_by_key_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"redeemed_at" timestamp with time zone,
	"redeemed_key_id" uuid,
	"device_name" text,
	CONSTRAINT "pairing_codes_codeHash_unique" UNIQUE("code_hash"),
	CONSTRAINT "pairing_codes_kind" CHECK ("pairing_codes"."kind" in ('bootstrap', 'cli', 'graphql'))
);
--> statement-breakpoint
CREATE INDEX "pairing_codes_created_by_key_id_index" ON "pairing_codes" USING btree ("created_by_key_id");--> statement-breakpoint
CREATE INDEX "pairing_codes_expires_at_index" ON "pairing_codes" USING btree ("expires_at");