CREATE TABLE "usual_terminals" (
	"leg_id" uuid NOT NULL,
	"data_source" text NOT NULL,
	"status" text NOT NULL,
	"why" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"departure" text,
	"arrival" text,
	"legs" integer,
	"received_at" timestamp with time zone,
	CONSTRAINT "usual_terminals_leg_id_data_source_pk" PRIMARY KEY("leg_id","data_source")
);
--> statement-breakpoint
ALTER TABLE "usual_terminals" ADD CONSTRAINT "usual_terminals_leg_id_data_source_flight_legs_id_data_source_fk" FOREIGN KEY ("leg_id","data_source") REFERENCES "public"."flight_legs"("id","data_source") ON DELETE cascade ON UPDATE no action;