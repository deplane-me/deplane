ALTER TABLE "audit_events" ADD COLUMN "api_key_id" uuid;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD COLUMN "api_key_id" uuid;