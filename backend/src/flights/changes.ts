import { TIME_FIELDS, type TimeField, type Times } from '../providers/observation.js';
import { clockOf } from '../time.js';
import type { Phase } from './phase.js';

// What changed, worked out the same way for every field: the new state is
// projected to strings (project), compared with what was last reported
// (flight_state.reported), and each difference that passes its field's rule
// becomes a flight_changes row with a plain sentence. One table of fields
// and rules here, not a hand-written comparison per field.

export interface Projectable {
  phase: Phase;
  actualDestIcao: string | null;
  times: Times;
  depTerminal: string | null;
  depGate: string | null;
  arrTerminal: string | null;
  arrGate: string | null;
  baggage: string | null;
  aircraftRegistration: string | null;
  aircraftTypeCode: string | null;
}

const TIME_NAMES: Record<TimeField, string> = {
  scheduledOut: 'departure.scheduledOut',
  estimatedOut: 'departure.estimatedOut',
  actualOut: 'departure.actualOut',
  scheduledOff: 'departure.scheduledOff',
  estimatedOff: 'departure.estimatedOff',
  actualOff: 'departure.actualOff',
  scheduledOn: 'arrival.scheduledOn',
  estimatedOn: 'arrival.estimatedOn',
  actualOn: 'arrival.actualOn',
  scheduledIn: 'arrival.scheduledIn',
  estimatedIn: 'arrival.estimatedIn',
  actualIn: 'arrival.actualIn',
};

export type Projection = Record<string, string | null>;

/** The state as the strings changes are told in: field names as the API has them. */
export function project(state: Projectable): Projection {
  const projection: Projection = {
    phase: state.phase.toUpperCase(),
    divertedTo: state.actualDestIcao,
    'departure.terminal': state.depTerminal,
    'departure.gate': state.depGate,
    'arrival.terminal': state.arrTerminal,
    'arrival.gate': state.arrGate,
    'arrival.baggage': state.baggage,
    'aircraft.registration': state.aircraftRegistration,
    'aircraft.typeCode': state.aircraftTypeCode,
  };
  for (const field of TIME_FIELDS) {
    projection[TIME_NAMES[field]] = state.times[field]?.toISOString() ?? null;
  }
  return projection;
}

export interface ChangeContext {
  originTimeZone: string;
  destinationTimeZone: string;
  /** "Oakland (OAK)", for a diversion. */
  airportName: (icao: string) => string;
  /** "Boeing 737-900", for a new aircraft type. */
  aircraftName: (typeCode: string) => string;
}

export interface Change {
  field: string;
  old: string | null;
  new: string | null;
  text: string;
}

// Estimates move by a minute or two on most polls; only a move of this much
// from the last one reported is news.
const ESTIMATE_TOLERANCE_MS = 5 * 60_000;

const WORDS: Record<string, { what: string; zone: 'origin' | 'destination' }> = {
  'departure.scheduledOut': { what: 'Scheduled departure moved to', zone: 'origin' },
  'departure.estimatedOut': { what: 'Departure now expected at', zone: 'origin' },
  'departure.actualOut': { what: 'Left the gate at', zone: 'origin' },
  'departure.scheduledOff': { what: 'Scheduled takeoff moved to', zone: 'origin' },
  'departure.estimatedOff': { what: 'Takeoff now expected at', zone: 'origin' },
  'departure.actualOff': { what: 'Took off at', zone: 'origin' },
  'arrival.scheduledOn': { what: 'Scheduled landing moved to', zone: 'destination' },
  'arrival.estimatedOn': { what: 'Landing now expected at', zone: 'destination' },
  'arrival.actualOn': { what: 'Landed at', zone: 'destination' },
  'arrival.scheduledIn': { what: 'Scheduled arrival moved to', zone: 'destination' },
  'arrival.estimatedIn': { what: 'Arrival now expected at', zone: 'destination' },
  'arrival.actualIn': { what: 'Arrived at the gate at', zone: 'destination' },
};

const LABELS: Record<string, string> = {
  'departure.gate': 'Departure gate',
  'departure.terminal': 'Departure terminal',
  'arrival.gate': 'Arrival gate',
  'arrival.terminal': 'Arrival terminal',
  'arrival.baggage': 'Baggage belt',
};

const EVENTS: Record<string, string> = {
  Out: 'gate departure',
  Off: 'takeoff',
  On: 'landing',
  In: 'gate arrival',
};

/** "Actual takeoff", for departure.actualOff. */
function withdrawn(field: string): string {
  const name = field.split('.')[1] ?? '';
  const kind = name.startsWith('actual') ? 'Actual' : 'Scheduled';
  return `${kind} ${EVENTS[name.replace(/^(actual|scheduled)/u, '')] ?? name}`;
}

function sentence(change: Omit<Change, 'text'>, context: ChangeContext): string | undefined {
  const { field, old, new: value } = change;
  const time = WORDS[field];
  if (time !== undefined) {
    if (value === null) {
      return field.includes('estimated') ? undefined : `${withdrawn(field)} time withdrawn`;
    }
    const zone = time.zone === 'origin' ? context.originTimeZone : context.destinationTimeZone;
    return `${time.what} ${clockOf(new Date(value), zone)}`;
  }
  const label = LABELS[field];
  if (label !== undefined) {
    if (value === null) {
      return `${label} ${old ?? ''} removed`.replace('  ', ' ');
    }
    if (old === null) {
      return `${label} ${value}`;
    }
    // The contract's own example: "Gate changed from G98 to G94".
    return field === 'departure.gate'
      ? `Gate changed from ${old} to ${value}`
      : `${label} changed from ${old} to ${value}`;
  }
  switch (field) {
    case 'phase':
      if (value === 'CANCELLED') {
        return 'Cancelled';
      }
      if (value === 'DIVERTED') {
        return 'Diverted';
      }
      // Only news when it's back from a cancellation.
      return old === 'CANCELLED' ? 'No longer cancelled' : undefined;
    case 'divertedTo':
      return value === null ? 'No longer diverted' : `Diverted to ${context.airportName(value)}`;
    case 'aircraft.registration':
      return value === null
        ? undefined
        : old === null
          ? `Aircraft ${value} assigned`
          : `Aircraft changed from ${old} to ${value}`;
    case 'aircraft.typeCode':
      return value === null || old === null
        ? undefined
        : `Aircraft changed to a ${context.aircraftName(value)}`;
    default:
      return undefined;
  }
}

/** For an estimate, what it's compared with: the last reported one, or the schedule. */
function baselineOf(field: string, reported: Projection): string | null {
  const previous = reported[field] ?? null;
  return previous ?? reported[field.replace('estimated', 'scheduled')] ?? null;
}

const moved = (a: string | null, b: string | null): boolean =>
  a === null || b === null || Math.abs(Date.parse(a) - Date.parse(b)) >= ESTIMATE_TOLERANCE_MS;

/**
 * The changes from what was last reported to the new state, and what's
 * reported now. An estimate within 5 minutes of the last one reported keeps
 * that one as its baseline, so small moves add up until they're news.
 */
export function diff(
  reported: Projection,
  next: Projection,
  context: ChangeContext,
): { changes: Change[]; reported: Projection } {
  const changes: Change[] = [];
  const now: Projection = { ...reported };
  for (const [field, value] of Object.entries(next)) {
    const previous = reported[field] ?? null;
    if (previous === value) {
      continue;
    }
    if (field.includes('estimated')) {
      const baseline = baselineOf(field, reported);
      if (value !== null && !moved(baseline, value)) {
        continue;
      }
    }
    now[field] = value;
    const text = sentence({ field, old: previous, new: value }, context);
    if (text !== undefined) {
      changes.push({ field, old: previous, new: value, text });
    }
  }
  return { changes, reported: now };
}
