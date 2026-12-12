CREATE TABLE "airport_layouts" (
	"icao" text PRIMARY KEY NOT NULL,
	"layout" jsonb NOT NULL,
	"data_as_of" timestamp with time zone,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "airport_layouts" ADD CONSTRAINT "airport_layouts_icao_airports_icao_fk" FOREIGN KEY ("icao") REFERENCES "public"."airports"("icao") ON DELETE no action ON UPDATE no action;