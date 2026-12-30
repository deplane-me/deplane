ALTER TABLE "saved_flights" ADD COLUMN "leave_minutes_before" integer;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "leave_travel_minutes" integer;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "leave_travel_mode" text;--> statement-breakpoint
ALTER TABLE "saved_flights" ADD COLUMN "leave_checked_at" timestamp with time zone;