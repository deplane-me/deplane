-- Airports' weather is no longer fetched: conditions are the delays alone,
-- so the METAR's columns go. The GraphQL fields stay (deprecated) for the
-- app's contract and answer null. A cache: losing what's in them is fine.
ALTER TABLE "airport_conditions" DROP COLUMN "temperature_f";--> statement-breakpoint
ALTER TABLE "airport_conditions" DROP COLUMN "sky";--> statement-breakpoint
ALTER TABLE "airport_conditions" DROP COLUMN "raw";--> statement-breakpoint
ALTER TABLE "airport_conditions" DROP COLUMN "observed_at";
