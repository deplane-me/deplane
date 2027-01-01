import { minutes } from '../time.js';
import type { ContentState } from './activity.js';
import { connectionUrgent, sameConnection } from './connection.js';

// How a Live Activity's content state differs from the last sent, as plain
// functions (activity.spec.ts): whether it changed, how urgent the change is,
// and what changed, for the audit trail (PUSH-CONTRACT.md).

const TIMES = [
  'departs',
  'departsScheduled',
  'arrives',
  'arrivesScheduled',
  'takeoff',
  'landing',
] as const;
const AT_ONCE = [
  'phase',
  'departureGate',
  'departureTerminal',
  'arrivalGate',
  'arrivalTerminal',
  'baggage',
  'divertedTo',
] as const;
const FLAGS = [
  'departed',
  'airborne',
  'landed',
  'arrived',
  'originTimeZone',
  'arrivalTimeZone',
] as const;
/** Absent when there's none. */
const MAYBE = ['gateWas', 'gateChangedAt', 'divertedCity'] as const;

/** Whether two content states are the same in everything but observedAt (and the data source's clock). */
export function sameState(a: ContentState | null, b: ContentState): boolean {
  return (
    a !== null &&
    [...TIMES, ...AT_ONCE, ...FLAGS].every((key) => a[key] === b[key]) &&
    MAYBE.every((key) => a[key] === b[key]) &&
    sameConnection(a.connection, b.connection)
  );
}

const BIG_MOVE_S = minutes(5) / 1000;

/**
 * 10 (at once) for a new phase (a cancellation or diversion among them), a
 * gate, terminal or belt, or a time moved 5 minutes or more, or the same of
 * its connection (one coming or going, another flight, its gate, terminal or
 * verdict, its time moved 5 minutes: connection.ts); 5 otherwise, which APNs
 * may hold back to save the battery.
 */
export function priorityOf(previous: ContentState | null, next: ContentState): 5 | 10 {
  if (
    previous === null ||
    AT_ONCE.some((key) => previous[key] !== next[key]) ||
    connectionUrgent(previous.connection, next.connection)
  ) {
    return 10;
  }
  const moved = TIMES.some((key) => {
    const [a, b] = [previous[key], next[key]];
    return a !== b && (a === null || b === null || Math.abs(a - b) >= BIG_MOVE_S);
  });
  return moved ? 10 : 5;
}

/** The content state's fields that differ from the last sent (observedAt aside): why an update is urgent or not. */
export function changedKeys(last: ContentState | null, next: ContentState): string[] {
  if (last === null) {
    return ['(nothing sent before)'];
  }
  const before: Record<string, unknown> = last;
  const changed = Object.entries(next)
    .filter(
      ([key, now]) =>
        key !== 'observedAt' && key !== 'clock' && key !== 'connection' && before[key] !== now,
    )
    .map(([key]) => key);
  return sameConnection(last.connection, next.connection) ? changed : [...changed, 'connection'];
}
