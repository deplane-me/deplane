import type { Times } from '../providers/observation.js';
import { hours, minutes } from '../time.js';

// A flight's big shifts: what a traveller should know moved, out of its
// changes (changes.ts), as plain functions (shifts.spec.ts). Worked out from
// flight_changes alone, so they're the same for whoever asks, whenever, and
// a past flight has them too.

/** How far a time must be from the last one told as a shift (or the schedule) to be a shift itself. */
const BIG_SHIFT_MS = minutes(15);

/** A delay still growing within this long of its last step is the same shift. */
const SAME_SHIFT_MS = hours(1);

/** A flight_changes row, as far as a shift needs it. */
export interface RecordedChange {
  observationId: number;
  field: string;
  old: string | null;
  new: string | null;
  text: string;
  createdAt: Date;
}

export interface BigShift {
  at: Date;
  field: string;
  old: string | null;
  new: string | null;
  text: string;
  /** For a time: how many minutes it moved, negative earlier. */
  minutes: number | null;
  /** The minutes are against the schedule, which `old` is. */
  fromSchedule: boolean;
}

/** One end's times: the gate's, or the runway's for a flight with no gate time there. */
interface End {
  scheduled: string;
  /** The estimate, and the time it happened: both are when it's expected, as last known. */
  expected: readonly string[];
  /** The schedule now, for a flight whose schedule never moved. */
  schedule: Date | null;
}

const DEPARTURE = 'departure.';
const ARRIVAL = 'arrival.';

function departureEnd(times: Times): End {
  const gate =
    times.scheduledOut !== null || times.estimatedOut !== null || times.actualOut !== null;
  const event = gate ? 'Out' : 'Off';
  return {
    scheduled: `${DEPARTURE}scheduled${event}`,
    expected: [`${DEPARTURE}estimated${event}`, `${DEPARTURE}actual${event}`],
    schedule: gate ? times.scheduledOut : times.scheduledOff,
  };
}

function arrivalEnd(times: Times): End {
  const gate = times.scheduledIn !== null || times.estimatedIn !== null || times.actualIn !== null;
  const event = gate ? 'In' : 'On';
  return {
    scheduled: `${ARRIVAL}scheduled${event}`,
    expected: [`${ARRIVAL}estimated${event}`, `${ARRIVAL}actual${event}`],
    schedule: gate ? times.scheduledIn : times.scheduledOn,
  };
}

const gap = (from: string, to: string): number => Date.parse(to) - Date.parse(from);
const isBig = (from: string, to: string): boolean => Math.abs(gap(from, to)) >= BIG_SHIFT_MS;

/**
 * The shift from one time to another, added to `shifts`; or, when the last
 * one was going the same way within the hour, that one taken further.
 */
function tell(
  shifts: BigShift[],
  change: RecordedChange,
  from: string,
  to: string,
  fromSchedule: boolean,
): void {
  const last = shifts.at(-1);
  const grows =
    last !== undefined &&
    last.old !== null &&
    Math.sign(last.minutes ?? 0) === Math.sign(gap(from, to)) &&
    change.createdAt.getTime() - last.at.getTime() <= SAME_SHIFT_MS;
  const start = grows && last.old !== null ? last.old : from;
  const shift: BigShift = {
    at: change.createdAt,
    field: change.field,
    old: start,
    new: to,
    text: change.text,
    minutes: Math.round(gap(start, to) / minutes(1)),
    fromSchedule: grows ? last.fromSchedule : fromSchedule,
  };
  if (grows) {
    shifts.pop();
  }
  shifts.push(shift);
}

/**
 * One end's big shifts, oldest first. Each time is compared with the last
 * one told, not the one before it, so small moves add up however far apart
 * they come, and ones that cancel out say nothing.
 */
function timeShifts(changes: readonly RecordedChange[], end: End): BigShift[] {
  const firstMove = changes.find((change) => change.field === end.scheduled);
  let schedule = firstMove === undefined ? (end.schedule?.toISOString() ?? null) : firstMove.old;
  let toldSchedule = schedule;
  let toldExpected: string | null = null;
  let retimedBy: number | null = null;
  const retimed: BigShift[] = [];
  const expected: BigShift[] = [];
  for (const change of changes) {
    const value = change.new;
    if (value === null) {
      continue;
    }
    if (change.field === end.scheduled) {
      schedule = value;
      if (toldSchedule === null) {
        toldSchedule = value;
      } else if (isBig(toldSchedule, value)) {
        // A schedule moved to about when it was already expected isn't news.
        if (toldExpected === null || isBig(toldExpected, value)) {
          tell(retimed, change, toldSchedule, value, false);
          retimedBy = change.observationId;
        }
        toldSchedule = value;
      }
    } else if (end.expected.includes(change.field)) {
      const from = toldExpected ?? schedule;
      if (from === null) {
        toldExpected = value;
      } else if (isBig(from, value)) {
        // The new schedule, in the same answer, has said it.
        const said =
          retimedBy === change.observationId && schedule !== null && !isBig(schedule, value);
        if (!said) {
          tell(expected, change, from, value, toldExpected === null);
        }
        toldExpected = value;
      }
    }
  }
  return [...retimed, ...expected];
}

const PLACES = new Set([
  'departure.terminal',
  'departure.gate',
  'arrival.terminal',
  'arrival.gate',
  'arrival.baggage',
  'aircraft.typeCode',
]);

/**
 * What else is a big shift: a cancellation or diversion (or its end), and a
 * gate, terminal, belt or aircraft type that was one thing and is another.
 * One given for the first time isn't: nothing moved.
 */
function otherShifts(changes: readonly RecordedChange[]): BigShift[] {
  const shifts: BigShift[] = [];
  const known = new Map<string, string | null>();
  const add = (change: RecordedChange, old: string | null) => {
    shifts.push({
      at: change.createdAt,
      field: change.field,
      old,
      new: change.new,
      text: change.text,
      minutes: null,
      fromSchedule: false,
    });
  };
  const diversions = new Set(
    changes
      .filter((change) => change.field === 'divertedTo' && change.new !== null)
      .map((change) => change.observationId),
  );
  for (const change of changes) {
    if (change.field === 'phase') {
      // "Diverted to Oakland (OAK)" says more than "Diverted" beside it.
      if (change.new !== 'DIVERTED' || !diversions.has(change.observationId)) {
        add(change, change.old);
      }
    } else if (change.field === 'divertedTo') {
      add(change, change.old);
      // Another airport: its gates and belts aren't the old one's moved.
      for (const place of PLACES) {
        if (place.startsWith(ARRIVAL)) {
          known.set(place, null);
        }
      }
    } else if (PLACES.has(change.field)) {
      // The last one given, though it was taken away in between.
      const had = known.get(change.field);
      const old = had === undefined ? change.old : had;
      if (change.new === null) {
        known.set(change.field, old);
        continue;
      }
      if (old !== null && old !== change.new) {
        add(change, old);
      }
      known.set(change.field, change.new);
    }
  }
  return shifts;
}

/** A flight's big shifts, newest first, from its changes, newest first (FlightStore.changes). */
export function bigShifts(newestFirst: readonly RecordedChange[], times: Times): BigShift[] {
  const changes = newestFirst.toReversed();
  return [
    ...otherShifts(changes),
    ...timeShifts(changes, departureEnd(times)),
    ...timeShifts(changes, arrivalEnd(times)),
  ].toSorted((a, b) => b.at.getTime() - a.at.getTime());
}
