import { sql } from 'drizzle-orm';
import {
  bigint,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The audit trail: one row per thing that happened to a flight (a poll, a
 * provider call, an ingest and its diff, a push decided or not, an APNs
 * attempt, a device or activity registered, what the phone says it saw),
 * append-only, so a reader can tell afterwards what the backend knew,
 * decided and sent, in order, and why (docs/DESIGN.md, "The audit trail").
 * Rows link to what caused them (cause_id) and share a correlation id per
 * poll or request; the ledger's, observations' and outbox's own rows are
 * linked by id, not copied. Pruned by age (audit/trail.service.ts): 90 days
 * in live, 14 in a preview data source. No foreign keys: a row outlives its leg,
 * device or outbox row.
 */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /** live or preview (src/data-source.ts). */
    dataSource: text().notNull(),
    /** When it happened: the server's clock, or the phone's for a client event. */
    at: timestamp({ withTimezone: true }).notNull(),
    /** poll.started, provider.call, ingest, push.queued … (audit/events.ts). */
    kind: text().notNull(),
    legId: uuid(),
    /** The flight's id as the API has it (UAL60-KSFO-2026-11-27), when known. */
    flightId: text(),
    deviceId: text(),
    /**
     * The API key whose GraphQL request it happened in (audit/scope.ts), its
     * id only, never the key; null for a poll, a job or a request with no key.
     */
    apiKeyId: uuid(),
    /** One per poll, request or send: ties a poll to its calls, diff and pushes. */
    correlationId: text().notNull(),
    /** The OpenTelemetry trace it was recorded in, when tracing is on. */
    traceId: text(),
    /** The event that led to this one. */
    causeId: bigint({ mode: 'number' }),
    /** provider_calls.id. */
    callId: bigint({ mode: 'number' }),
    /** flight_observations.id. */
    observationId: bigint({ mode: 'number' }),
    /** push_outbox.id. */
    outboxId: bigint({ mode: 'number' }),
    /** One line, as the audit script prints it. */
    summary: text().notNull(),
    /** What a reader needs to check it (audit/events.ts says what's in each kind). */
    detail: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    /** For an event recorded at most once (a decision repeated every minute): its key. */
    onceKey: text(),
  },
  (table) => [
    index().on(table.dataSource, table.legId, table.at),
    index().on(table.dataSource, table.at),
    index().on(table.correlationId),
    index()
      .on(table.outboxId)
      .where(sql`${table.outboxId} is not null`),
    uniqueIndex()
      .on(table.onceKey)
      .where(sql`${table.onceKey} is not null`),
  ],
);
