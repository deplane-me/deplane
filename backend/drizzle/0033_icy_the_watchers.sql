ALTER TABLE "flight_state" ADD COLUMN "arr_runway" text;--> statement-breakpoint
ALTER TABLE "usual_terminals" ADD COLUMN "departure_runway" text;--> statement-breakpoint
ALTER TABLE "usual_terminals" ADD COLUMN "arrival_runway" text;