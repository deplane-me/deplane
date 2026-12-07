import { Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { PREVIEW, isPreview, LIVE, type DataSource } from '../data-source.js';
import { auditEvents, type Executor, pruneAuditBatch, sourced } from '../sourced/gate.js';
import { days } from '../time.js';
import { boundedDetail, type Kind } from './events.js';
import { type AuditScope, currentScope } from './scope.js';
import { count, currentTraceId } from './telemetry.js';

/** What can write a row: the pool, or a transaction under way (the event goes or stays with it). */
export type Writer = Executor;

export interface AuditInput {
  kind: Kind;
  summary: string;
  /** The scope's, else live. */
  dataSource?: DataSource;
  /** The data source's clock now (Clock.at), unless given (a client event's own time). */
  at?: Date;
  legId?: string | null;
  flightId?: string | null;
  deviceId?: string | null;
  /** The scope's root event (a poll.started), unless given. */
  causeId?: number | null;
  callId?: number | null;
  observationId?: number | null;
  outboxId?: number | null;
  detail?: Record<string, unknown>;
  /** Recorded once ever under this key: a repeat is a no-op (returns 0). */
  onceKey?: string;
}

type Row = typeof auditEvents.$inferInsert & { correlationId: string; dataSource: string };

/** How long the trail keeps events: a live data source's for 90 days, a preview's for 14. */
const RETENTION_MS = { live: days(90), preview: days(14) };
const PRUNE_EVERY_MS = 60 * 60_000;
const PRUNE_BATCH = 5000;

/** The row an event is written as, filled in from the scope it's recorded in. */
/** A listener told of each event written (the change feed: events/). */
type Recorded = (
  dataSource: DataSource,
  kind: Kind,
  about: { legId: string | null; apiKeyId: string | null },
) => void;

function rowOf(
  input: AuditInput,
  scope: AuditScope | undefined,
  now: (dataSource: DataSource) => Date,
): Row {
  const legId = input.legId ?? scope?.legId ?? null;
  const fromScope = legId !== null && legId === scope?.legId ? scope.flightId : null;
  const dataSource = input.dataSource ?? scope?.dataSource ?? LIVE;
  return {
    dataSource,
    at: input.at ?? now(dataSource),
    kind: input.kind,
    legId,
    flightId: input.flightId ?? fromScope ?? null,
    deviceId: input.deviceId ?? null,
    apiKeyId: scope?.apiKeyId ?? null,
    correlationId: scope?.correlationId ?? crypto.randomUUID(),
    traceId: currentTraceId(),
    causeId: input.causeId === undefined ? (scope?.rootEventId ?? null) : input.causeId,
    callId: input.callId ?? null,
    observationId: input.observationId ?? null,
    outboxId: input.outboxId ?? null,
    summary: input.summary.slice(0, 500),
    detail: boundedDetail(input.detail ?? {}),
    onceKey: input.onceKey ?? null,
  };
}

/** The ids a log line carries, those that are set. */
const idsOf = (row: Row) =>
  Object.fromEntries(
    (['traceId', 'flightId', 'legId', 'deviceId', 'causeId', 'outboxId'] as const).flatMap((key) =>
      row[key] === null || row[key] === undefined ? [] : [[key, row[key]]],
    ),
  );

/**
 * Writes the audit trail (audit.table.ts): each event in the caller's
 * transaction when it has one, so a write rolled back takes its events with
 * it. Each event also goes out as one structured log line (kind, ids,
 * correlation id and trace id, its summary: never a raw body or a whole
 * token), is counted (flights.audit.events) and is told to the listeners
 * (the change feed, events/, for GET /api/events). Never throws outside a
 * transaction: a trail that can't be written mustn't stop a poll.
 */
@Injectable()
export class AuditTrail {
  private readonly logger = new Logger('Audit');
  private prunedAt = 0;

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
  ) {}

  private readonly listeners = new Set<Recorded>();

  /** Told each event recorded, its data source and kind (and leg and key, if it has them), once it's written. */
  onRecorded(listener: Recorded): void {
    this.listeners.add(listener);
  }

  /** Records one event; its id, or 0 for a repeated onceKey (or, outside a transaction, a failed write). */
  async record(input: AuditInput, db?: Writer): Promise<number> {
    // In the event's data source's time: a data source on its own clock reads its trail in it.
    const row = rowOf(input, currentScope(), (dataSource) => this.clock.at(dataSource));
    let id = 0;
    try {
      const { dataSource, ...unsourced } = row;
      const [stored] = await sourced(db ?? this.database.db, dataSource)
        .insert(auditEvents)
        .values(unsourced)
        .onConflictDoNothing()
        .returning({ id: auditEvents.id });
      id = stored?.id ?? 0;
    } catch (error) {
      // In a transaction, the transaction is lost anyway: let it fail.
      if (db !== undefined) {
        throw error;
      }
      this.logger.error({ event: row.kind, err: error, msg: 'Couldn’t write an audit event' });
      return 0;
    }
    if (id !== 0) {
      count('flights.audit.events', { kind: row.kind, data_source: row.dataSource });
      this.logger.log({
        event: row.kind,
        auditId: id,
        dataSource: row.dataSource,
        correlationId: row.correlationId,
        ...idsOf(row),
        msg: row.summary,
      });
      for (const listener of this.listeners) {
        listener(row.dataSource, input.kind, {
          legId: row.legId ?? null,
          apiKeyId: row.apiKeyId ?? null,
        });
      }
    }
    return id;
  }

  /** The push.queued event an outbox row was recorded with. */
  async queuedFor(dataSource: DataSource, outboxId: number) {
    const [row] = await sourced(this.database.db, dataSource)
      .select({
        id: auditEvents.id,
        correlationId: auditEvents.correlationId,
        flightId: auditEvents.flightId,
      })
      .from(auditEvents)
      .where(and(eq(auditEvents.outboxId, outboxId), eq(auditEvents.kind, 'push.queued')))
      .limit(1);
    return row;
  }

  /** Drops what's past its data source's retention, a batch at a time, at most hourly. Returns how many went. */
  async pruneIfDue(): Promise<number> {
    const now = this.clock.now().getTime();
    if (now - this.prunedAt < PRUNE_EVERY_MS) {
      return 0;
    }
    this.prunedAt = now;
    let removed = 0;
    for (const dataSource of [LIVE, PREVIEW]) {
      const before = new Date(
        now - (isPreview(dataSource) ? RETENTION_MS.preview : RETENTION_MS.live),
      );
      const previews = dataSource !== LIVE;
      let gone = PRUNE_BATCH;
      while (gone === PRUNE_BATCH) {
        gone = await pruneAuditBatch(this.database.db, previews, before, PRUNE_BATCH);
        removed += gone;
      }
    }
    return removed;
  }
}
