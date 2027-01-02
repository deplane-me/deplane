CREATE TABLE "ground_tracks" (
	"leg_id" uuid NOT NULL,
	"data_source" text NOT NULL,
	"positions" jsonb NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ground_tracks_leg_id_data_source_pk" PRIMARY KEY("leg_id","data_source")
);
--> statement-breakpoint
ALTER TABLE "ground_tracks" ADD CONSTRAINT "ground_tracks_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;