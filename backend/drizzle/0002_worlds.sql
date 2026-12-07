-- Live and demo, two worlds in one database (docs/DESIGN.md, "Live and
-- demo"): a world column on every table of flight data and the owner's
-- state, in its keys. Everything stored so far is live. The column is added
-- with that default for the rows already there, then the default goes, so
-- every write from now on names its world.
CREATE TABLE "demo_seeds" (
	"world" text NOT NULL,
	"day" date NOT NULL,
	"seeded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "demo_seeds_world_day_pk" PRIMARY KEY("world","day")
);
--> statement-breakpoint
ALTER TABLE "flight_legs" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_designators" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_refs" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "aircraft" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_observations" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_state" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_changes" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "seeded_on" date;--> statement-breakpoint
ALTER TABLE "tracking" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_positions" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "search_cache" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "airport_conditions" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD COLUMN "world" text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_legs" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "flight_designators" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "provider_refs" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "aircraft" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "flight_observations" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "flight_state" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "flight_changes" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "saved_flights" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "tracking" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "flight_positions" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "search_cache" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "airport_conditions" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "provider_calls" ALTER COLUMN "world" DROP DEFAULT;--> statement-breakpoint
-- The keys, with the world in them.
ALTER TABLE "flight_legs" DROP CONSTRAINT "flight_legs_operatingAirlineIcao_flightNumber_originIcao_localDepartureDate_unique";--> statement-breakpoint
ALTER TABLE "flight_legs" ADD CONSTRAINT "flight_legs_world_operatingAirlineIcao_flightNumber_originIcao_localDepartureDate_unique" UNIQUE("world","operating_airline_icao","flight_number","origin_icao","local_departure_date");--> statement-breakpoint
ALTER TABLE "flight_legs" ADD CONSTRAINT "flight_legs_id_world_unique" UNIQUE("id","world");--> statement-breakpoint
ALTER TABLE "provider_refs" DROP CONSTRAINT "provider_refs_provider_external_id_pk";--> statement-breakpoint
ALTER TABLE "provider_refs" ADD CONSTRAINT "provider_refs_world_provider_external_id_pk" PRIMARY KEY("world","provider","external_id");--> statement-breakpoint
ALTER TABLE "aircraft" DROP CONSTRAINT "aircraft_pkey";--> statement-breakpoint
ALTER TABLE "aircraft" ADD CONSTRAINT "aircraft_world_registration_pk" PRIMARY KEY("world","registration");--> statement-breakpoint
ALTER TABLE "flight_positions" DROP CONSTRAINT "flight_positions_provider_external_id_pk";--> statement-breakpoint
ALTER TABLE "flight_positions" ADD CONSTRAINT "flight_positions_world_provider_external_id_pk" PRIMARY KEY("world","provider","external_id");--> statement-breakpoint
ALTER TABLE "search_cache" DROP CONSTRAINT "search_cache_pkey";--> statement-breakpoint
ALTER TABLE "search_cache" ADD CONSTRAINT "search_cache_world_key_pk" PRIMARY KEY("world","key");--> statement-breakpoint
ALTER TABLE "airport_conditions" DROP CONSTRAINT "airport_conditions_pkey";--> statement-breakpoint
ALTER TABLE "airport_conditions" ADD CONSTRAINT "airport_conditions_world_icao_pk" PRIMARY KEY("world","icao");--> statement-breakpoint
-- A row hanging off a leg is in its leg's world: (leg_id, world) → flight_legs (id, world).
ALTER TABLE "flight_designators" DROP CONSTRAINT "flight_designators_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "flight_designators" ADD CONSTRAINT "flight_designators_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_refs" DROP CONSTRAINT "provider_refs_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "provider_refs" ADD CONSTRAINT "provider_refs_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_observations" DROP CONSTRAINT "flight_observations_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "flight_observations" ADD CONSTRAINT "flight_observations_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_state" DROP CONSTRAINT "flight_state_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "flight_state" ADD CONSTRAINT "flight_state_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_changes" DROP CONSTRAINT "flight_changes_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "flight_changes" ADD CONSTRAINT "flight_changes_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_flights" DROP CONSTRAINT "saved_flights_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "saved_flights" ADD CONSTRAINT "saved_flights_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracking" DROP CONSTRAINT "tracking_leg_id_flight_legs_id_fk";--> statement-breakpoint
ALTER TABLE "tracking" ADD CONSTRAINT "tracking_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The indexes the queries use, each starting with the world. (The poller's
-- tracking index stays as it was: it claims across worlds.)
DROP INDEX "flight_designators_airline_icao_flight_number_index";--> statement-breakpoint
CREATE INDEX "flight_designators_world_airline_icao_flight_number_index" ON "flight_designators" USING btree ("world","airline_icao","flight_number");--> statement-breakpoint
DROP INDEX "flight_state_aircraft_registration_index";--> statement-breakpoint
CREATE INDEX "flight_state_world_aircraft_registration_index" ON "flight_state" USING btree ("world","aircraft_registration");--> statement-breakpoint
CREATE INDEX "saved_flights_world_index" ON "saved_flights" USING btree ("world");--> statement-breakpoint
DROP INDEX "provider_calls_called_at_index";--> statement-breakpoint
CREATE INDEX "provider_calls_world_provider_called_at_index" ON "provider_calls" USING btree ("world","provider","called_at");
