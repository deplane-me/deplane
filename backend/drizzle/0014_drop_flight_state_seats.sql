-- Undoes the reverted 0014_flight_state_seats, which ran in prod and preview
-- before #84 was reverted. IF EXISTS: a fresh database never had the columns.
ALTER TABLE "flight_state" DROP COLUMN IF EXISTS "seats_first";--> statement-breakpoint
ALTER TABLE "flight_state" DROP COLUMN IF EXISTS "seats_business";--> statement-breakpoint
ALTER TABLE "flight_state" DROP COLUMN IF EXISTS "seats_economy";
