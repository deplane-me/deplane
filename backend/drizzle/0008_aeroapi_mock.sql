CREATE SCHEMA "aeroapi_mock";
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."airport_delays" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aeroapi_mock"."airport_delays_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"airport" text NOT NULL,
	"color" text NOT NULL,
	"category" text,
	"delay_secs" integer NOT NULL,
	"reasons" text[] NOT NULL,
	"starts" timestamp with time zone,
	"ends" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."announcements" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aeroapi_mock"."announcements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"fa_flight_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."faults" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aeroapi_mock"."faults_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"match" text NOT NULL,
	"status" integer NOT NULL,
	"delay_ms" integer NOT NULL,
	"remaining" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."flights" (
	"fa_flight_id" text PRIMARY KEY NOT NULL,
	"ident" text NOT NULL,
	"codeshares" text[] NOT NULL,
	"origin" text NOT NULL,
	"registration" text NOT NULL,
	"scheduled_out" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."generated_dates" (
	"local_date" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."requests" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aeroapi_mock"."requests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone NOT NULL,
	"now" timestamp with time zone NOT NULL,
	"path" text NOT NULL,
	"query" jsonb NOT NULL,
	"status" integer NOT NULL,
	"result_sets" integer NOT NULL,
	"fa_flight_ids" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."served" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aeroapi_mock"."served_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"fa_flight_id" text NOT NULL,
	"record" text NOT NULL,
	"now" timestamp with time zone NOT NULL,
	"served_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"body" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aeroapi_mock"."transitions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aeroapi_mock"."transitions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"fa_flight_id" text NOT NULL,
	"record" text NOT NULL,
	"now" timestamp with time zone NOT NULL,
	"previous_now" timestamp with time zone NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"rewound" boolean NOT NULL,
	"allowed" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "aeroapi_mock"."announcements" ADD CONSTRAINT "announcements_fa_flight_id_flights_fa_flight_id_fk" FOREIGN KEY ("fa_flight_id") REFERENCES "aeroapi_mock"."flights"("fa_flight_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcements_fa_flight_id_at_index" ON "aeroapi_mock"."announcements" USING btree ("fa_flight_id","at");--> statement-breakpoint
CREATE INDEX "flights_ident_scheduled_out_index" ON "aeroapi_mock"."flights" USING btree ("ident","scheduled_out");--> statement-breakpoint
CREATE INDEX "flights_origin_scheduled_out_index" ON "aeroapi_mock"."flights" USING btree ("origin","scheduled_out");--> statement-breakpoint
CREATE INDEX "flights_registration_scheduled_out_index" ON "aeroapi_mock"."flights" USING btree ("registration","scheduled_out");--> statement-breakpoint
CREATE INDEX "served_fa_flight_id_id_index" ON "aeroapi_mock"."served" USING btree ("fa_flight_id","id");--> statement-breakpoint
CREATE INDEX "transitions_fa_flight_id_id_index" ON "aeroapi_mock"."transitions" USING btree ("fa_flight_id","id");