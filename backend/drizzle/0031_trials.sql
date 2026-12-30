CREATE TABLE "trial_flights" (
	"user_id" uuid NOT NULL,
	"flight_id" text NOT NULL,
	"data_source" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trial_flights_user_id_data_source_flight_id_pk" PRIMARY KEY("user_id","data_source","flight_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trial" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trial_flights" ADD CONSTRAINT "trial_flights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "users_trials" ON "users" USING btree ("created_at") WHERE "users"."trial";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_trial_is_member" CHECK (not "users"."trial" or "users"."role" = 'member');