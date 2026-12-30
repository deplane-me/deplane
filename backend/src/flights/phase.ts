import type { Times } from '../providers/observation.js';
import { minutes } from '../time.js';
import { type PollSchedule, SHIPPED_SCHEDULE } from './poll-schedule.js';

// Our own phases, from the times and flags alone: never the provider's
// status words. Later evidence wins, so a missing gate-out time doesn't hold
// back a flight that has taken off.

const PHASES = [
  'scheduled',
  'departed',
  'en_route',
  'landed',
  'arrived',
  'cancelled',
  'diverted',
] as const;
export type Phase = (typeof PHASES)[number];

export function phaseOf(input: { times: Times; cancelled: boolean; diverted: boolean }): Phase {
  const { times } = input;
  if (input.cancelled) {
    return 'cancelled';
  }
  if (input.diverted) {
    return 'diverted';
  }
  if (times.actualIn !== null) {
    return 'arrived';
  }
  if (times.actualOn !== null) {
    return 'landed';
  }
  if (times.actualOff !== null) {
    return 'en_route';
  }
  if (times.actualOut !== null) {
    return 'departed';
  }
  return 'scheduled';
}

/** The poll plan's band (polling.ts) when it stops for isDownWithoutGate. */
export const LANDED_NO_GATE = 'landed-no-gate';

/**
 * Whether it's been on the ground `taxiInStopAfter` (the schedule's) with
 * still no gate-arrival time: some flights never get one (FlightAware has no
 * gate feed for them), so it's taken as over then, from the times alone. An
 * actual in is never made up for it: finishedAt is its wheels-on. So is one
 * down where it was diverted to, an airport it was never given a gate at.
 */
export function isDownWithoutGate(
  phase: Phase,
  times: Times,
  now: Date,
  schedule: Pick<PollSchedule, 'taxiInStopAfter'> = SHIPPED_SCHEDULE,
): boolean {
  return (
    (phase === 'landed' || phase === 'diverted') &&
    times.actualIn === null &&
    times.actualOn !== null &&
    now.getTime() >= times.actualOn.getTime() + minutes(schedule.taxiInStopAfter)
  );
}

/**
 * The times to show for a flight at `now`: as stored, but once it's over with
 * no gate time (isDownWithoutGate) without the scheduled and estimated in, so
 * it's shown by its runway times, down at its wheels-on, and not as expected
 * at the gate for good. Left alone with no scheduled on to show instead.
 */
export function timesToShow(
  phase: Phase,
  times: Times,
  now: Date,
  schedule: Pick<PollSchedule, 'taxiInStopAfter'> = SHIPPED_SCHEDULE,
): Times {
  return times.scheduledOn !== null && isDownWithoutGate(phase, times, now, schedule)
    ? { ...times, scheduledIn: null, estimatedIn: null }
    : times;
}

/**
 * Whether nothing more will happen to it at `now`: at the gate, cancelled, in
 * where it was diverted to, or down an hour with no gate time
 * (isDownWithoutGate). Polling stops (after a last look at the gate).
 */
export function isFinished(
  phase: Phase,
  times: Times,
  now: Date,
  schedule: Pick<PollSchedule, 'taxiInStopAfter'> = SHIPPED_SCHEDULE,
): boolean {
  return (
    phase === 'arrived' ||
    phase === 'cancelled' ||
    (phase === 'diverted' && times.actualIn !== null) ||
    isDownWithoutGate(phase, times, now, schedule)
  );
}

/** When it finished: at the gate, else on the ground (no gate time ever), else (cancelled) when it was due. */
export function finishedAt(times: Times): Date | null {
  return times.actualIn ?? times.actualOn ?? times.scheduledIn ?? times.scheduledOn;
}
