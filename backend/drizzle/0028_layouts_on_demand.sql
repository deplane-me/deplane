CREATE TABLE "airport_layout_requests" (
	"icao" text PRIMARY KEY NOT NULL,
	"queued_at" timestamp with time zone NOT NULL,
	"listed" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "airport_layouts" ADD COLUMN "usable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "airport_layouts" ADD COLUMN "why" text;--> statement-breakpoint
ALTER TABLE "airport_layout_requests" ADD CONSTRAINT "airport_layout_requests_icao_airports_icao_fk" FOREIGN KEY ("icao") REFERENCES "public"."airports"("icao") ON DELETE cascade ON UPDATE no action;