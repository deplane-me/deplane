import { z } from 'zod';

import type { TrailEvent } from '../../src/audit/checks/index.js';
import type { TestApp } from './app.js';

// The audit queries as the audit script (scripts/audit.ts) sends them, in
// the preview data source, and their answer read back as the checks' events.

const TIMELINE = `
  dataSource since until truncated spentUsd
  flights { flightId legId originTimeZone destinationTimeZone }
  events { id at kind flightId legId deviceId correlationId traceId causeId callId observationId outboxId summary detail }
  findings { check severity message eventIds }
  counts { name count }
`;

interface AuditEventBody {
  id: string;
  at: string;
  kind: string;
  flightId: string | null;
  legId: string | null;
  deviceId: string | null;
  correlationId: string;
  causeId: string | null;
  callId: string | null;
  outboxId: string | null;
  summary: string;
  detail: string;
}

export interface AuditBody {
  dataSource: string;
  until: string;
  truncated: boolean;
  spentUsd: number;
  flights: { flightId: string; originTimeZone: string | null }[];
  events: AuditEventBody[];
  findings: { check: string; severity: string; message: string; eventIds: string[] }[];
  counts: { name: string; count: number }[];
}

export const timeline = (
  t: TestApp,
  flight: string,
  on: string | null = null,
  includeRaw = false,
) =>
  t.preview<{ auditTimeline: AuditBody }>(
    `query($f: String!, $on: LocalDate, $raw: Boolean!) {
      auditTimeline(flight: $f, on: $on, includeRaw: $raw) { ${TIMELINE} }
    }`,
    { f: flight, on, raw: includeRaw },
  );

export const windowOf = (t: TestApp, since: string) =>
  t.preview<{ auditWindow: AuditBody }>(
    `query($since: DateTime!) { auditWindow(since: $since) { ${TIMELINE} } }`,
    { since },
  );

const Detail = z.record(z.string(), z.unknown());
const id = (value: string | null) => (value === null ? null : Number(value));

/** A timeline's events as the checks take them. */
export const toTrail = (body: AuditBody): TrailEvent[] =>
  body.events.map((event) => ({
    ...event,
    dataSource: body.dataSource,
    id: Number(event.id),
    at: new Date(event.at),
    causeId: id(event.causeId),
    callId: id(event.callId),
    outboxId: id(event.outboxId),
    detail: Detail.parse(JSON.parse(event.detail)),
  }));
