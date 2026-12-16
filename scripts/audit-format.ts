// The audit trail as text (scripts/audit.ts prints it): one line per event,
// its time in UTC and in the flight's own zone, its id, kind, correlation id
// and summary, then indented detail lines a reader greps for (diffs as
// `field: old → new`, alerts' words, Live Activity states, APNs' answers),
// then the findings with the rule each broke. Dense, not pretty: the reader
// is a person or a Claude session after the fact.

import { z } from 'zod';

const maybe = z.string().nullable();

/** An auditTimeline or auditWindow answer, as the API gives it. */
export const Timeline = z.object({
  until: z.string(),
  truncated: z.boolean(),
  spentUsd: z.number(),
  flights: z.array(
    z.object({ flightId: z.string(), originTimeZone: maybe, destinationTimeZone: maybe }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      kind: z.string(),
      flightId: maybe,
      deviceId: maybe,
      correlationId: z.string(),
      causeId: maybe,
      outboxId: maybe,
      summary: z.string(),
      detail: z.string(),
    }),
  ),
  findings: z.array(
    z.object({
      check: z.string(),
      severity: z.string(),
      message: z.string(),
      eventIds: z.array(z.string()),
    }),
  ),
  counts: z.array(z.object({ name: z.string(), count: z.number() })),
});

export type AuditTimeline = z.infer<typeof Timeline>;

type Detail = Record<string, unknown>;

const text = (value: unknown): string =>
  value === null || value === undefined
    ? '∅'
    : typeof value === 'string'
      ? value
      : JSON.stringify(value);

const record = (value: unknown): Detail =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const records = (value: unknown): Detail[] => list(value).map((each) => record(each));
const texts = (value: unknown): string =>
  list(value)
    .map((each) => text(each))
    .join(', ');

/** "17:30:00 EST", in a zone; empty without one. */
export function localTime(iso: string, zone: string | null): string {
  if (zone === null) {
    return '';
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

/** A Live Activity content state, as one line: phase, times (UTC), gates, observedAt. */
function stateLine(state: Detail): string {
  const at = (key: string) => {
    const seconds = state[key];
    return typeof seconds === 'number' ? new Date(seconds * 1000).toISOString().slice(11, 19) : '∅';
  };
  return [
    `phase=${text(state.phase)}`,
    `departs=${at('departs')}`,
    `arrives=${at('arrives')}`,
    `gate=${text(state.departureGate)}`,
    `arrGate=${text(state.arrivalGate)}`,
    `belt=${text(state.baggage)}`,
    `observedAt=${at('observedAt')}`,
  ].join(' ');
}

function ingestLines(detail: Detail): string[] {
  const phase = record(detail.phase);
  const lines = [
    `phase: ${text(phase.before)} → ${text(phase.after)}  source=${text(detail.source)}`,
  ];
  for (const entry of records(detail.diff)) {
    lines.push(`diff ${text(entry.field)}: ${text(entry.old)} → ${text(entry.new)}`);
  }
  for (const change of records(detail.reported)) {
    lines.push(`reported ${text(change.field)}: “${text(change.text)}”`);
  }
  const held = texts(detail.held);
  if (held !== '') {
    lines.push(`held (not told): ${held}`);
  }
  return lines;
}

function queuedLines(detail: Detail): string[] {
  const aps = record(record(detail.payload).aps);
  const lines = [
    `to ${text(detail.token)} (${text(detail.tokenKind)}, ${text(detail.environment)}) priority=${text(detail.priority)} collapse=${text(detail.collapseId)} outbox=${text(detail.outboxId)}`,
  ];
  const alert = record(aps.alert);
  if (alert.title !== undefined) {
    lines.push(
      `alert: “${text(alert.title)}” — “${text(alert.body)}” ${text(aps['interruption-level'])}`,
    );
  }
  for (const item of records(detail.news)) {
    lines.push(`news ${text(item.field)}: ${text(item.old)} → ${text(item.new)}`);
  }
  if (aps['content-state'] !== undefined) {
    lines.push(`state: ${stateLine(record(aps['content-state']))}`);
  }
  for (const key of ['stale-date', 'dismissal-date']) {
    const seconds = aps[key];
    if (typeof seconds === 'number') {
      lines.push(`${key}: ${new Date(seconds * 1000).toISOString()}`);
    }
  }
  if (detail.reason !== undefined || detail.changed !== undefined) {
    const changed = detail.changed === undefined ? '' : `; changed ${texts(detail.changed)}`;
    lines.push(`why: ${text(detail.reason)}${changed}`);
  }
  return lines;
}

/** The indented lines under an event, by kind. */
export function detailLines(kind: string, detail: Detail): string[] {
  switch (kind) {
    case 'ingest':
      return ingestLines(detail);
    case 'push.queued':
      return queuedLines(detail);
    case 'push.skipped':
      return [`no ${text(detail.push)}: ${text(detail.reason)}`];
    case 'apns.attempt':
      return [
        `status=${text(detail.status)} reason=${text(detail.reason)} apns-id=${text(detail.apnsId)} → ${text(detail.result)} (${text(detail.durationMs)} ms, outbox ${text(detail.outboxId)})`,
      ];
    case 'poll.planned':
      return detail.input === undefined
        ? []
        : [
            `from: phase=${text(record(detail.input).phase)} lastPolledAt=${text(record(detail.input).lastPolledAt)}`,
          ];
    default:
      return kind.startsWith('client.')
        ? [
            `notificationId=${text(detail.notificationId)} event=${text(detail.event)} observedAt=${text(detail.observedAt)} app=${text(detail.appVersion)}`,
          ]
        : [];
  }
}

/** The whole timeline as text, ending with what the checks found. */
export function formatTimeline(
  timeline: AuditTimeline,
  rules: Map<string, string>,
  asked: { dataSource: string; since: string | null },
): string {
  const zones = new Map(timeline.flights.map((each) => [each.flightId, each.originTimeZone]));
  const head = [
    `${timeline.flights.map((each) => each.flightId).join(' ') || '(no flight)'}  data source=${asked.dataSource}  events=${String(timeline.events.length)}${timeline.truncated ? ' (truncated)' : ''}  spent=$${timeline.spentUsd.toFixed(4)}  since=${asked.since ?? '∅'}  until=${timeline.until}`,
    `zones: ${timeline.flights.map((each) => `${each.flightId}=${each.originTimeZone ?? '∅'}→${each.destinationTimeZone ?? '∅'}`).join(' ')}`,
    `counts: ${timeline.counts.map((each) => `${each.name}=${String(each.count)}`).join(' ')}`,
    '',
  ];
  const lines = timeline.events.flatMap((event) => {
    const local = localTime(
      event.at,
      event.flightId === null ? null : (zones.get(event.flightId) ?? null),
    );
    const ids = [
      `#${event.id}`,
      `c:${event.correlationId.slice(0, 8)}`,
      ...(event.causeId === null ? [] : [`←#${event.causeId}`]),
      ...(event.deviceId === null ? [] : [`dev:${event.deviceId.slice(0, 8)}`]),
    ].join(' ');
    const first = `${event.at}${local === '' ? '' : ` (${local})`} ${event.kind} ${ids}  ${event.summary}`;
    const detail: unknown = JSON.parse(event.detail);
    return [first, ...detailLines(event.kind, record(detail)).map((line) => `    ${line}`)];
  });
  const certain = timeline.findings.filter((each) => each.severity === 'CERTAIN').length;
  const findings = [
    '',
    `FINDINGS ${String(timeline.findings.length)} (${String(certain)} certain, ${String(timeline.findings.length - certain)} look)`,
    ...timeline.findings.flatMap((each) => [
      `  ${each.severity} ${each.check}: ${each.message}  [${each.eventIds.map((id) => `#${id}`).join(' ')}]`,
      `      rule: ${rules.get(each.check) ?? '?'}`,
    ]),
  ];
  return [...head, ...lines, ...findings].join('\n');
}
