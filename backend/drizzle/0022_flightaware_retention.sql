-- FlightAware's raw data is kept no longer than FLIGHTAWARE_RETENTION_DAYS
-- (docs/flightaware-data.md): the retention job (src/retention/) clears an
-- observation's payload (so it may be null), reduces an airport filled in
-- from FlightAware to its codes (so its coordinates may be null), and needs
-- to know when each codeshare and fa_flight_id was last received.
ALTER TABLE "flight_observations" ALTER COLUMN "payload" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "airports" ALTER COLUMN "latitude" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "airports" ALTER COLUMN "longitude" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "flight_designators" ADD COLUMN "received_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_refs" ADD COLUMN "received_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Rows from before: when the leg's state was last written from an answer
-- (each answer names its codeshares and fa_flight_id again), else when the
-- leg (or the ref) was made.
UPDATE "flight_designators" d SET "received_at" = coalesce(
  (SELECT s."observed_at" FROM "flight_state" s WHERE s."leg_id" = d."leg_id"),
  (SELECT l."created_at" FROM "flight_legs" l WHERE l."id" = d."leg_id"),
  d."received_at");--> statement-breakpoint
UPDATE "provider_refs" r SET "received_at" = coalesce(
  (SELECT s."observed_at" FROM "flight_state" s WHERE s."leg_id" = r."leg_id"),
  r."created_at");--> statement-breakpoint
CREATE INDEX "flight_changes_data_source_created_at_index" ON "flight_changes" USING btree ("data_source","created_at");--> statement-breakpoint
CREATE INDEX "flight_designators_data_source_received_at_index" ON "flight_designators" USING btree ("data_source","received_at");--> statement-breakpoint
CREATE INDEX "flight_observations_data_source_observed_at_index" ON "flight_observations" USING btree ("data_source","observed_at") WHERE "flight_observations"."payload" is not null;--> statement-breakpoint
CREATE INDEX "flight_state_data_source_observed_at_index" ON "flight_state" USING btree ("data_source","observed_at");--> statement-breakpoint
CREATE INDEX "provider_refs_data_source_received_at_index" ON "provider_refs" USING btree ("data_source","received_at");
