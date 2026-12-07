-- Data sources (docs/DESIGN.md, "Data sources"): what was a world is a data
-- source, and the demo is Preview. Every `world` column becomes
-- `data_source`, with its keys, foreign keys and indexes renamed to match,
-- and the stored `demo` (and any `demo:<device>`) becomes `preview` (and
-- `preview:<device>`). Live's and the mock's rows keep their values. The
-- (leg_id, data_source) foreign keys come off while the values move and go
-- back on after, checked again.
ALTER TABLE "flight_designators" DROP CONSTRAINT "flight_designators_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "provider_refs" DROP CONSTRAINT "provider_refs_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "flight_observations" DROP CONSTRAINT "flight_observations_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "flight_state" DROP CONSTRAINT "flight_state_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "flight_changes" DROP CONSTRAINT "flight_changes_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "saved_flights" DROP CONSTRAINT "saved_flights_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "tracking" DROP CONSTRAINT "tracking_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "live_activities" DROP CONSTRAINT "live_activities_leg_id_world_flight_legs_id_world_fk";--> statement-breakpoint
ALTER TABLE "demo_seeds" RENAME TO "preview_seeds";--> statement-breakpoint
ALTER TABLE "preview_seeds" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "preview_seeds" RENAME CONSTRAINT "demo_seeds_world_day_pk" TO "preview_seeds_data_source_day_pk";--> statement-breakpoint
ALTER TABLE "flight_legs" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "flight_designators" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "provider_refs" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "aircraft" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "flight_observations" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "flight_state" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "flight_changes" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "saved_flights" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "tracking" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "flight_positions" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "search_cache" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "airport_conditions" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "provider_calls" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "devices" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "live_activities" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "push_outbox" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "audit_events" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "aeroapi_mock"."clock" RENAME COLUMN "world" TO "data_source";--> statement-breakpoint
ALTER TABLE "flight_legs" RENAME CONSTRAINT "flight_legs_world_operatingAirlineIcao_flightNumber_originIcao_localDepartureDate_unique" TO "flight_legs_dataSource_operatingAirlineIcao_flightNumber_originIcao_localDepartureDate_unique";--> statement-breakpoint
ALTER TABLE "flight_legs" RENAME CONSTRAINT "flight_legs_id_world_unique" TO "flight_legs_id_dataSource_unique";--> statement-breakpoint
ALTER TABLE "provider_refs" RENAME CONSTRAINT "provider_refs_world_provider_external_id_pk" TO "provider_refs_data_source_provider_external_id_pk";--> statement-breakpoint
ALTER TABLE "aircraft" RENAME CONSTRAINT "aircraft_world_registration_pk" TO "aircraft_data_source_registration_pk";--> statement-breakpoint
ALTER TABLE "flight_positions" RENAME CONSTRAINT "flight_positions_world_provider_external_id_pk" TO "flight_positions_data_source_provider_external_id_pk";--> statement-breakpoint
ALTER TABLE "search_cache" RENAME CONSTRAINT "search_cache_world_key_pk" TO "search_cache_data_source_key_pk";--> statement-breakpoint
ALTER TABLE "airport_conditions" RENAME CONSTRAINT "airport_conditions_world_icao_pk" TO "airport_conditions_data_source_icao_pk";--> statement-breakpoint
ALTER INDEX "flight_designators_world_airline_icao_flight_number_index" RENAME TO "flight_designators_data_source_airline_icao_flight_number_index";--> statement-breakpoint
ALTER INDEX "flight_state_world_aircraft_registration_index" RENAME TO "flight_state_data_source_aircraft_registration_index";--> statement-breakpoint
ALTER INDEX "saved_flights_world_index" RENAME TO "saved_flights_data_source_index";--> statement-breakpoint
ALTER INDEX "provider_calls_world_provider_called_at_index" RENAME TO "provider_calls_data_source_provider_called_at_index";--> statement-breakpoint
ALTER INDEX "provider_calls_world_leg_id_index" RENAME TO "provider_calls_data_source_leg_id_index";--> statement-breakpoint
ALTER INDEX "devices_world_index" RENAME TO "devices_data_source_index";--> statement-breakpoint
ALTER INDEX "live_activities_world_leg_id_index" RENAME TO "live_activities_data_source_leg_id_index";--> statement-breakpoint
ALTER INDEX "audit_events_world_leg_id_at_index" RENAME TO "audit_events_data_source_leg_id_at_index";--> statement-breakpoint
ALTER INDEX "audit_events_world_at_index" RENAME TO "audit_events_data_source_at_index";--> statement-breakpoint
-- demo → preview, demo:<device> → preview:<device>.
UPDATE "preview_seeds" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "flight_legs" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "flight_designators" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "provider_refs" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "aircraft" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "flight_observations" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "flight_state" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "flight_changes" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "saved_flights" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "tracking" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "flight_positions" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "search_cache" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "airport_conditions" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "provider_calls" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "devices" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "live_activities" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "push_outbox" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
UPDATE "audit_events" SET "data_source" = 'preview' || substr("data_source", 5) WHERE "data_source" = 'demo' OR "data_source" LIKE 'demo:%';--> statement-breakpoint
ALTER TABLE "flight_designators" ADD CONSTRAINT "flight_designators_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_refs" ADD CONSTRAINT "provider_refs_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_observations" ADD CONSTRAINT "flight_observations_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_state" ADD CONSTRAINT "flight_state_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flight_changes" ADD CONSTRAINT "flight_changes_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD CONSTRAINT "saved_flights_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracking" ADD CONSTRAINT "tracking_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_activities" ADD CONSTRAINT "live_activities_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;
