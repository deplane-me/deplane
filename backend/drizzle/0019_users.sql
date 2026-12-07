CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disabled_at" timestamp with time zone,
	CONSTRAINT "users_role" CHECK ("users"."role" in ('owner', 'member'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "users_one_owner" ON "users" USING btree ("role") WHERE "users"."role" = 'owner';--> statement-breakpoint
-- The server's one user so far: its owner, who has everything there is.
INSERT INTO "users" ("name", "role") VALUES ('Owner', 'owner');--> statement-breakpoint
CREATE TABLE "api_key_users" (
	"api_key_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_key_users" ADD CONSTRAINT "api_key_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_key_users_user_id_index" ON "api_key_users" USING btree ("user_id");--> statement-breakpoint
-- Every key there is, the owner's: paired phones keep working, as the owner.
INSERT INTO "api_key_users" ("api_key_id", "user_id")
	SELECT "api_keys"."id", "users"."id" FROM "api_keys", "users" WHERE "users"."role" = 'owner';--> statement-breakpoint
-- Every saved flight, the owner's.
ALTER TABLE "saved_flights" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "saved_flights" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner');--> statement-breakpoint
ALTER TABLE "saved_flights" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_flights" DROP CONSTRAINT "saved_flights_pkey";--> statement-breakpoint
ALTER TABLE "saved_flights" ADD CONSTRAINT "saved_flights_user_id_leg_id_pk" PRIMARY KEY("user_id","leg_id");--> statement-breakpoint
ALTER TABLE "saved_flights" ADD CONSTRAINT "saved_flights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_flights_leg_id_index" ON "saved_flights" USING btree ("leg_id");--> statement-breakpoint
-- Every preview seed, the owner's.
ALTER TABLE "preview_seeds" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "preview_seeds" SET "user_id" = (SELECT "id" FROM "users" WHERE "role" = 'owner');--> statement-breakpoint
ALTER TABLE "preview_seeds" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "preview_seeds" DROP CONSTRAINT "preview_seeds_data_source_day_pk";--> statement-breakpoint
ALTER TABLE "preview_seeds" ADD CONSTRAINT "preview_seeds_user_id_data_source_day_pk" PRIMARY KEY("user_id","data_source","day");--> statement-breakpoint
ALTER TABLE "preview_seeds" ADD CONSTRAINT "preview_seeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
