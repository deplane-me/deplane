import { type Finding, runChecks, type TrailEvent } from './index.js';

// Made-up trails for the checks' specs (alerts.spec.ts, activities.spec.ts,
// polling.spec.ts, sending.spec.ts): the fewest events that make a check
// speak, or keep it quiet. The e2e tests run the checks over a real trail,
// clean and doctored (test/audit-checks.e2e-spec.ts).

export const T0 = Date.parse('2026-11-27T20:00:00Z');
export const PHONE = '7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d';
const LEG = '00000000-0000-4000-8000-000000000001';
const FLIGHT = 'UAL2012-KEWR-2026-11-27';
const UNTIL = new Date(T0 + 6 * 3_600_000);
let next = 0;

/** An event `minute` minutes after T0, on UA 2012's leg. */
export function ev(minute: number, kind: string, fields: Partial<TrailEvent> = {}): TrailEvent {
  next += 1;
  return {
    id: next,
    at: new Date(T0 + minute * 60_000),
    dataSource: 'preview',
    kind,
    legId: LEG,
    flightId: FLIGHT,
    deviceId: null,
    correlationId: `c${String(minute)}`,
    causeId: null,
    callId: null,
    outboxId: null,
    summary: kind,
    detail: {},
    ...fields,
  };
}

/** What one check finds in a trail, the timeline ending six hours after T0. */
export const found = (events: TrailEvent[], check: string): Finding[] =>
  runChecks(events, { until: UNTIL }).filter((each) => each.check === check);

export const messages = (events: TrailEvent[], check: string): string[] =>
  found(events, check).map((each) => each.message);

export const snapshot = (fields: Record<string, string | null> = {}) => ({
  'departure.gate': 'C71',
  'arrival.actualIn': null,
  'departure.actualOut': null,
  'departure.actualOff': null,
  'arrival.actualOn': null,
  ...fields,
});

export const ingest = (
  minute: number,
  detail: Record<string, unknown> = {},
  fields: Partial<TrailEvent> = {},
) =>
  ev(minute, 'ingest', {
    detail: {
      source: 'poll',
      phase: { before: 'scheduled', after: 'scheduled' },
      before: snapshot(),
      after: snapshot(),
      reported: [],
      zones: { origin: 'America/New_York', destination: 'America/Los_Angeles' },
      ...detail,
    },
    ...fields,
  });

export const queued = (
  minute: number,
  push: string,
  detail: Record<string, unknown>,
  fields: Partial<TrailEvent> = {},
) =>
  ev(minute, 'push.queued', {
    deviceId: PHONE,
    detail: { push, priority: 10, payload: { aps: {} }, ...detail },
    ...fields,
  });

export const registered = (minute: number, switches: Record<string, unknown> = {}) =>
  ev(minute, 'device.registered', {
    legId: null,
    flightId: null,
    deviceId: PHONE,
    detail: {
      notifications: true,
      liveActivities: true,
      apnsToken: 'a1a1a1a1',
      startToken: 'b1b1b1b1',
      movedFrom: null,
      ...switches,
    },
  });

export const attempt = (
  minute: number,
  detail: Record<string, unknown>,
  fields: Partial<TrailEvent> = {},
) =>
  ev(minute, 'apns.attempt', {
    deviceId: PHONE,
    detail: {
      push: 'alert',
      outboxId: 1,
      attempt: 1,
      status: 200,
      reason: null,
      result: 'sent',
      ...detail,
    },
    ...fields,
  });

export const gate = {
  field: 'departure.gate',
  old: 'C71',
  new: 'C93',
  text: 'Gate changed from C71 to C93',
};

/** A Live Activity content state, everything unknown but what's given. */
export const state = (fields: Record<string, unknown> = {}) => ({
  phase: 'SCHEDULED',
  departs: null,
  departsScheduled: null,
  arrives: null,
  arrivesScheduled: null,
  takeoff: null,
  landing: null,
  departed: false,
  airborne: false,
  landed: false,
  arrived: false,
  originTimeZone: 'America/New_York',
  arrivalTimeZone: 'America/Los_Angeles',
  departureGate: null,
  departureTerminal: null,
  arrivalGate: null,
  arrivalTerminal: null,
  baggage: null,
  divertedTo: null,
  observedAt: 0,
  ...fields,
});

export const seconds = (ms: number) => Math.floor(ms / 1000);
