-- The audit trail (docs/DESIGN.md, "The audit trail"): one row per thing
-- that happened to a flight, append-only, pruned by age by the app. A new
-- table only: nothing that's there is touched.
CREATE TABLE "audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"world" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"leg_id" uuid,
	"flight_id" text,
	"device_id" text,
	"correlation_id" text NOT NULL,
	"trace_id" text,
	"cause_id" bigint,
	"call_id" bigint,
	"observation_id" bigint,
	"outbox_id" bigint,
	"summary" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"once_key" text
);
--> statement-breakpoint
CREATE INDEX "audit_events_world_leg_id_at_index" ON "audit_events" USING btree ("world","leg_id","at");--> statement-breakpoint
CREATE INDEX "audit_events_world_at_index" ON "audit_events" USING btree ("world","at");--> statement-breakpoint
CREATE INDEX "audit_events_correlation_id_index" ON "audit_events" USING btree ("correlation_id");--> statement-breakpoint
CREATE INDEX "audit_events_outbox_id_index" ON "audit_events" USING btree ("outbox_id") WHERE "audit_events"."outbox_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "audit_events_once_key_index" ON "audit_events" USING btree ("once_key") WHERE "audit_events"."once_key" is not null;