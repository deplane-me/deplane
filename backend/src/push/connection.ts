import { z } from 'zod';

import { arrivalOf, departureOf, scheduledDepartureOf } from '../providers/observation.js';
import { hours, minutes } from '../time.js';
import { usualMinimum } from './usual-minimum.js';
import { codeOf, type PushLeg, type PushView } from './view.js';

// A Live Activity's connection, as a plain function (connection.spec.ts): the
// next saved flight out of where this one lands, and whether there's time to
// make it. The app's own rule (deplane-ios, Derivations.swift
// `Connection.after`), so the widget and the app's pages agree
// (PUSH-CONTRACT.md). A next leg with the same airline and number (QF 3
// Sydney, Auckland, New York) is the same flight stopping: STOP, nothing to
// catch.

const seconds = (at: Date): number => Math.floor(at.getTime() / 1000);
const secondsOf = (at: Date | null): number | null => (at === null ? null : seconds(at));

const VerdictSchema = z.enum(['SAFE', 'TIGHT', 'AT_RISK', 'STOP']);
export type Verdict = z.infer<typeof VerdictSchema>;

/** What the widget shows of the connection; in the content state as `connection`. */
export const ConnectionSchema = z.object({
  /** "UA 60": its airline's IATA code, else ICAO, and number. */
  name: z.string(),
  /** Where it goes: IATA, else ICAO. */
  destination: z.string(),
  gate: z.string().nullable(),
  terminal: z.string().nullable(),
  /** Its best gate departure (runway's without gate times), whole seconds. */
  departs: z.number().int(),
  departsScheduled: z.number().int(),
  verdict: VerdictSchema,
  // For once this flight is down and the card is the next one's. Absent in a
  // state stored before they were sent.
  /** Its id, as the API gives it. */
  flightId: z.string().optional(),
  airlineIcao: z.string().optional(),
  /** Its best gate arrival (runway's without gate times), whole seconds, and the scheduled one. */
  arrives: z.number().int().nullable().optional(),
  arrivesScheduled: z.number().int().nullable().optional(),
  arrivalTerminal: z.string().nullable().optional(),
  arrivalTimeZone: z.string().optional(),
});
export type Connection = z.infer<typeof ConnectionSchema>;

const WITHIN_MS = hours(24);
/** The least time to go by when the usual minimum isn't known. */
const LEAST_MINUTES = 15;
/** This much over the least is safe. */
const COMFORT_MINUTES = 30;

/**
 * At risk under the usual minimum (usual-minimum.ts), tight up to half an
 * hour over it, safe from there. The app also counts the walk between gates;
 * the backend doesn't know it.
 */
export function verdictOf(spare: number, minimum: number | null): Verdict {
  const least = minimum ?? LEAST_MINUTES;
  if (spare >= least + COMFORT_MINUTES) {
    return 'SAFE';
  }
  return spare >= least ? 'TIGHT' : 'AT_RISK';
}

/** When a leg is scheduled to leave, in ms; never, for one with no time. */
const leavesAt = (leg: PushLeg): number => scheduledDepartureOf(leg.times)?.getTime() ?? -Infinity;

/**
 * The flight it connects to, if any: of `onward`, the earliest scheduled to
 * leave from where it lands (the diversion airport, when diverted), not
 * cancelled, after it reaches the gate (best known) and less than a day
 * after. A cancelled flight connects with nothing.
 */
export function nextFlightOf(
  view: Pick<PushView, 'phase' | 'times' | 'destination' | 'divertedTo' | 'onward'>,
): PushLeg | undefined {
  const arrives = arrivalOf(view.times)?.getTime();
  if (view.phase === 'cancelled' || arrives === undefined) {
    return undefined;
  }
  const landsAt = (view.divertedTo ?? view.destination).icao;
  const [first] = view.onward
    .filter((leg) => {
      const leaves = leavesAt(leg);
      return (
        leg.phase !== 'cancelled' &&
        leg.origin.icao === landsAt &&
        leaves > arrives &&
        leaves - arrives < WITHIN_MS
      );
    })
    .toSorted((a, b) => leavesAt(a) - leavesAt(b));
  return first;
}

/** Whether `next` is the same flight going on: its airline and number. */
const stopsFor = (
  view: Pick<PushView, 'airlineIcao' | 'number'>,
  next: Pick<PushLeg, 'airlineIcao' | 'number'>,
): boolean => next.airlineIcao === view.airlineIcao && next.number === view.number;

/** The connection the content state carries, or null when there's none. */
export function connectionOf(
  view: Pick<
    PushView,
    | 'airlineIcao'
    | 'airlineIata'
    | 'number'
    | 'phase'
    | 'times'
    | 'origin'
    | 'destination'
    | 'divertedTo'
    | 'onward'
  >,
): Connection | null {
  const next = nextFlightOf(view);
  const arrives = arrivalOf(view.times);
  const scheduled = next === undefined ? null : scheduledDepartureOf(next.times);
  if (next === undefined || arrives === null || scheduled === null) {
    return null;
  }
  const spare = Math.round((scheduled.getTime() - arrives.getTime()) / minutes(1));
  // Where the next one leaves is where this one lands (nextFlightOf).
  const least = usualMinimum({ from: view.origin, at: next.origin, to: next.destination }, [
    view.airlineIata,
    next.airlineIata,
  ]);
  return {
    name: `${next.airlineIata ?? next.airlineIcao} ${next.number}`,
    destination: codeOf(next.destination),
    gate: next.depGate,
    terminal: next.depTerminal,
    departs: seconds(departureOf(next.times) ?? scheduled),
    departsScheduled: seconds(scheduled),
    verdict: stopsFor(view, next) ? 'STOP' : verdictOf(spare, least),
    flightId: next.flightId,
    airlineIcao: next.airlineIcao,
    arrives: secondsOf(arrivalOf(next.times)),
    arrivesScheduled: secondsOf(next.times.scheduledIn ?? next.times.scheduledOn),
    arrivalTerminal: next.arrTerminal,
    arrivalTimeZone: next.destination.timeZone,
  };
}

/** Whether two connections show the same; `null` and absent are both none. */
export function sameConnection(
  a: Connection | null | undefined,
  b: Connection | null | undefined,
): boolean {
  if (a === undefined || a === null || b === undefined || b === null) {
    return (a ?? null) === (b ?? null);
  }
  const fields = [
    'name',
    'destination',
    'gate',
    'terminal',
    'departs',
    'departsScheduled',
    'verdict',
    'flightId',
    'airlineIcao',
    'arrives',
    'arrivesScheduled',
    'arrivalTerminal',
    'arrivalTimeZone',
  ] as const;
  return fields.every((key) => (a[key] ?? null) === (b[key] ?? null));
}

const BIG_MOVE_S = minutes(5) / 1000;

/**
 * Whether a change of connection is urgent: one coming or going, another
 * flight, a gate, terminal or verdict, or a time moved 5 minutes or more.
 */
export function connectionUrgent(
  a: Connection | null | undefined,
  b: Connection | null | undefined,
): boolean {
  if (a === undefined || a === null || b === undefined || b === null) {
    return (a ?? null) !== (b ?? null);
  }
  const at = ['name', 'destination', 'gate', 'terminal', 'verdict'] as const;
  if (at.some((key) => a[key] !== b[key])) {
    return true;
  }
  return (['departs', 'departsScheduled'] as const).some(
    (key) => Math.abs(a[key] - b[key]) >= BIG_MOVE_S,
  );
}
