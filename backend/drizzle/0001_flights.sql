CREATE TYPE "public"."flight_phase" AS ENUM('scheduled', 'departed', 'en_route', 'landed', 'arrived', 'cancelled', 'diverted');--> statement-breakpoint
CREATE TABLE "airport_conditions" (
	"icao" text PRIMARY KEY NOT NULL,
	"operations" text,
	"temperature_f" integer,
	"sky" text,
	"raw" text,
	"observed_at" timestamp with time zone,
	"notices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aircraft" (
	"registration" text PRIMARY KEY NOT NULL,
	"type_code" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "flight_changes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "flight_changes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"leg_id" uuid NOT NULL,
	"observation_id" bigint NOT NULL,
	"field" text NOT NULL,
	"old" text,
	"new" text,
	"text" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "flight_designators" (
	"leg_id" uuid NOT NULL,
	"airline_icao" text NOT NULL,
	"flight_number" text NOT NULL,
	"is_operating" boolean NOT NULL,
	CONSTRAINT "flight_designators_leg_id_airline_icao_flight_number_pk" PRIMARY KEY("leg_id","airline_icao","flight_number")
);
--> statement-breakpoint
CREATE TABLE "flight_legs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operating_airline_icao" text NOT NULL,
	"flight_number" text NOT NULL,
	"origin_icao" text NOT NULL,
	"local_departure_date" date NOT NULL,
	"leg_seq" smallint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flight_legs_operatingAirlineIcao_flightNumber_originIcao_localDepartureDate_unique" UNIQUE("operating_airline_icao","flight_number","origin_icao","local_departure_date")
);
--> statement-breakpoint
CREATE TABLE "flight_observations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "flight_observations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"leg_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"source" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"normalized" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "flight_positions" (
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"altitude_feet" integer,
	"ground_speed_mph" integer,
	"heading" double precision,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "flight_positions_provider_external_id_pk" PRIMARY KEY("provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "flight_state" (
	"leg_id" uuid PRIMARY KEY NOT NULL,
	"phase" "flight_phase" NOT NULL,
	"planned_dest_icao" text NOT NULL,
	"actual_dest_icao" text,
	"scheduled_out" timestamp with time zone,
	"estimated_out" timestamp with time zone,
	"actual_out" timestamp with time zone,
	"scheduled_off" timestamp with time zone,
	"estimated_off" timestamp with time zone,
	"actual_off" timestamp with time zone,
	"scheduled_on" timestamp with time zone,
	"estimated_on" timestamp with time zone,
	"actual_on" timestamp with time zone,
	"scheduled_in" timestamp with time zone,
	"estimated_in" timestamp with time zone,
	"actual_in" timestamp with time zone,
	"dep_gate" text,
	"dep_terminal" text,
	"arr_gate" text,
	"arr_terminal" text,
	"baggage" text,
	"aircraft_registration" text,
	"aircraft_type_code" text,
	"inbound_leg_id" uuid,
	"inbound_external_id" text,
	"distance_miles" integer,
	"progress_percent" smallint,
	"provider_status" text,
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"reported" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_refs" (
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"leg_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_refs_provider_external_id_pk" PRIMARY KEY("provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "saved_flights" (
	"leg_id" uuid PRIMARY KEY NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tracking" (
	"leg_id" uuid PRIMARY KEY NOT NULL,
	"next_poll_at" timestamp with time zone,
	"reason" text NOT NULL,
	"last_polled_at" timestamp with time zone,
	"polls" integer DEFAULT 0 NOT NULL,
	"aircraft_fetched_at" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_calls" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "provider_calls_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"purpose" text NOT NULL,
	"leg_id" uuid,
	"status" text NOT NULL,
	"http_status" integer,
	"pages" integer NOT NULL,
	"cost_usd" double precision NOT NULL,
	"error" text,
	"called_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "airlines" (
	"icao" text PRIMARY KEY NOT NULL,
	"iata" text,
	"name" text NOT NULL,
	"country" text,
	"callsign" text,
	"alliance" text,
	"phone" text,
	"website" text,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "airports" (
	"icao" text PRIMARY KEY NOT NULL,
	"iata" text,
	"lid" text,
	"name" text NOT NULL,
	"city" text,
	"country_code" text,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"time_zone" text NOT NULL,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "flight_changes" ADD CONSTRAINT "flight_changes_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_changes" ADD CONSTRAINT "flight_changes_observation_id_flight_observations_id_fk" FOREIGN KEY ("observation_id") REFERENCES "public"."flight_observations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_designators" ADD CONSTRAINT "flight_designators_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_legs" ADD CONSTRAINT "flight_legs_operating_airline_icao_airlines_icao_fk" FOREIGN KEY ("operating_airline_icao") REFERENCES "public"."airlines"("icao") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_legs" ADD CONSTRAINT "flight_legs_origin_icao_airports_icao_fk" FOREIGN KEY ("origin_icao") REFERENCES "public"."airports"("icao") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_observations" ADD CONSTRAINT "flight_observations_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_state" ADD CONSTRAINT "flight_state_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_state" ADD CONSTRAINT "flight_state_planned_dest_icao_airports_icao_fk" FOREIGN KEY ("planned_dest_icao") REFERENCES "public"."airports"("icao") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_state" ADD CONSTRAINT "flight_state_actual_dest_icao_airports_icao_fk" FOREIGN KEY ("actual_dest_icao") REFERENCES "public"."airports"("icao") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_state" ADD CONSTRAINT "flight_state_inbound_leg_id_flight_legs_id_fk" FOREIGN KEY ("inbound_leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_refs" ADD CONSTRAINT "provider_refs_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD CONSTRAINT "saved_flights_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracking" ADD CONSTRAINT "tracking_leg_id_flight_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."flight_legs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "search_cache_expires_at_index" ON "search_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "flight_changes_leg_id_created_at_index" ON "flight_changes" USING btree ("leg_id","created_at");--> statement-breakpoint
CREATE INDEX "flight_designators_airline_icao_flight_number_index" ON "flight_designators" USING btree ("airline_icao","flight_number");--> statement-breakpoint
CREATE INDEX "flight_observations_leg_id_observed_at_index" ON "flight_observations" USING btree ("leg_id","observed_at");--> statement-breakpoint
CREATE INDEX "flight_state_aircraft_registration_index" ON "flight_state" USING btree ("aircraft_registration");--> statement-breakpoint
CREATE INDEX "provider_refs_leg_id_index" ON "provider_refs" USING btree ("leg_id");--> statement-breakpoint
CREATE INDEX "tracking_next_poll_at_index" ON "tracking" USING btree ("next_poll_at") WHERE "tracking"."next_poll_at" is not null;--> statement-breakpoint
CREATE INDEX "provider_calls_called_at_index" ON "provider_calls" USING btree ("called_at");--> statement-breakpoint
CREATE INDEX "airlines_iata_index" ON "airlines" USING btree ("iata");--> statement-breakpoint
CREATE INDEX "airports_iata_index" ON "airports" USING btree ("iata");