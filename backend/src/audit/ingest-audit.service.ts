import { Injectable } from '@nestjs/common';

import type { Change } from '../flights/changes.js';
import type { Placed } from '../flights/placement.service.js';
import type { StateRow } from '../flights/record.js';
import type { NextState } from '../flights/state.js';
import { toJson } from '../providers/observation.js';
import { currentScope, lastCall } from './scope.js';
import { diffOf, type Snapshot, snapshotOf } from './snapshot.js';
import { count, inSpan } from './telemetry.js';
import { AuditTrail, type Writer } from './trail.service.js';

/** An ingest as ingest.service.ts wrote it. */
export interface Ingested {
  legId: string;
  placed: Placed;
  observationId: number;
  source: string;
  /** The state before: undefined for a leg seen for the first time. */
  state: StateRow | undefined;
  next: NextState;
  changes: readonly Change[];
  changeIds?: number[];
  /** The zones its times are told in (changes.ts' context). */
  zones?: { origin: string; destination: string };
}

function summaryOf(ingest: Ingested, before: Snapshot | null, differ: number): string {
  const told = ingest.changes.map((change) => change.text).join('. ');
  if (before === null) {
    return `First stored (${ingest.source}): ${ingest.next.phase}`;
  }
  if (differ === 0) {
    return `Unchanged (${ingest.source})`;
  }
  return `${String(differ)} field(s) differ (${ingest.source}), ${String(ingest.changes.length)} reported${told === '' ? '' : `: ${told}`}`;
}

/**
 * Each ingest in the audit trail, in its transaction: the state before and
 * after, every field that differs (the diff), which of those were reported
 * as changes and which held back (an estimate within 5 minutes of the last
 * one told, or nothing worth a sentence), and "unchanged" when nothing did.
 * Linked to the provider call it came from and the observation it wrote.
 */
@Injectable()
export class IngestAudit {
  constructor(private readonly trail: AuditTrail) {}

  /** `fn` in the ingest's span (flights.ingest). */
  span<T>(placed: Placed, source: string, fn: () => Promise<T>): Promise<T> {
    const attributes = {
      'flights.data_source': placed.dataSource,
      'flights.flight_id': placed.id,
      'flights.source': source,
      'flights.correlation_id': currentScope()?.correlationId ?? '',
    };
    return inSpan('flights.ingest', attributes, fn);
  }

  /** Records it; its event's id, which the pushes it makes name as their cause. */
  written(tx: Writer, ingest: Ingested): Promise<number> {
    const { placed, state, next, changes } = ingest;
    const before = state === undefined ? null : snapshotOf(state);
    const after = snapshotOf(next);
    const diff = diffOf(before, after);
    const reported = new Set(changes.map((change) => change.field));
    const call = lastCall();
    for (const change of changes) {
      count('flights.changes', { data_source: placed.dataSource, field: change.field });
    }
    count('flights.ingests', {
      dataSource: placed.dataSource,
      source: ingest.source,
      changed: diff.length > 0,
    });
    return this.trail.record(
      {
        kind: 'ingest',
        dataSource: placed.dataSource,
        legId: ingest.legId,
        flightId: placed.id,
        callId: call?.id ?? null,
        observationId: ingest.observationId,
        ...(call === undefined ? {} : { causeId: call.eventId }),
        summary: summaryOf(ingest, before, diff.length),
        detail: {
          source: ingest.source,
          provider: placed.observed.observation.provider,
          kind: placed.observed.observation.kind,
          created: before === null,
          unchanged: before !== null && diff.length === 0,
          phase: { before: state?.phase ?? null, after: next.phase },
          version: { before: state?.version ?? null, after: (state?.version ?? 0) + 1 },
          before,
          after,
          diff,
          reported: changes.map((change, index) => ({
            ...change,
            id: ingest.changeIds?.[index] ?? null,
          })),
          held: diff.filter((entry) => !reported.has(entry.field)).map((entry) => entry.field),
          zones: ingest.zones ?? null,
          observation: toJson(placed.observed.observation),
        },
      },
      tx,
    );
  }
}
