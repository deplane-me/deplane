-- Pushes (docs/DESIGN.md, "Pushes"): the phones the app registers, each in
-- one world; their Live Activities, one per flight per device, ever; and the
-- outbox the worker sends from, written with the state that caused each push.
CREATE TABLE "devices" (
	"id" text PRIMARY KEY NOT NULL,
	"world" text NOT NULL,
	"name" text,
	"environment" text NOT NULL,
	"apns_token" text,
	"start_token" text,
	"notifications" boolean NOT NULL,
	"live_activities" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_activities" (
	"device_id" text NOT NULL,
	"leg_id" uuid NOT NULL,
	"world" text NOT NULL,
	"token" text,
	"last_state" jsonb,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_activities_device_id_leg_id_pk" PRIMARY KEY("device_id","leg_id")
);
--> statement-breakpoint
CREATE TABLE "push_outbox" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "push_outbox_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"world" text NOT NULL,
	"kind" text NOT NULL,
	"device_id" text NOT NULL,
	"leg_id" uuid,
	"token_kind" text NOT NULL,
	"token" text NOT NULL,
	"environment" text NOT NULL,
	"push_type" text NOT NULL,
	"topic" text NOT NULL,
	"priority" smallint NOT NULL,
	"collapse_id" text,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "live_activities" ADD CONSTRAINT "live_activities_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_activities" ADD CONSTRAINT "live_activities_leg_id_world_flight_legs_id_world_fk" FOREIGN KEY ("leg_id","world") REFERENCES "public"."flight_legs"("id","world") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "devices_world_index" ON "devices" USING btree ("world");--> statement-breakpoint
CREATE INDEX "live_activities_world_leg_id_index" ON "live_activities" USING btree ("world","leg_id");--> statement-breakpoint
CREATE INDEX "push_outbox_next_attempt_at_index" ON "push_outbox" USING btree ("next_attempt_at") WHERE "push_outbox"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "push_outbox_device_id_leg_id_index" ON "push_outbox" USING btree ("device_id","leg_id");