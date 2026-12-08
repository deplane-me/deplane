import { emptyTimes, type Times } from '../providers/observation.js';
import { minutes } from '../time.js';
import { phaseOf } from './phase.js';
import { type Life, type Observed, onTime } from './poll-life.js';
import { type PollSchedule, scheduleFrom } from './poll-schedule.js';
import { nextPoll } from './polling.js';

// Made-up flights for the polling specs (polling.spec.ts, poll-life.spec.ts):
// one leaving at T, on time or with its times moving as the poller would see.

/**
 * The shipped table with airports' conditions switched on (they ship off:
 * AIRPORT_CONDITIONS_ENABLED), so the code that fetches them stays tested.
 */
export const CONDITIONS_ON: PollSchedule = scheduleFrom(
  JSON.stringify({ version: 'conditions-on', conditions: { enabled: true } }),
);

const T = new Date('2026-12-12T16:30:00Z').getTime();
export const at = (offset: number) => new Date(T + offset);

/** A flight `length` gate to gate, leaving at T: 15 minutes taxiing out, 8 in. */
export function scheduled(length: number): Times {
  return {
    ...emptyTimes(),
    scheduledOut: at(0),
    scheduledOff: at(minutes(15)),
    scheduledOn: at(length - minutes(8)),
    scheduledIn: at(length),
  };
}

/** Its polls as lines: when (from T), the rule that made it due, what it cost. */
export function lines(life: Life): string[] {
  return life.polls.map((poll) => {
    const offset = poll.at.getTime() - T;
    const total = Math.round(Math.abs(offset) / 60_000);
    const when = `T${offset < 0 ? '-' : '+'}${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, '0')}`;
    return `${when} ${poll.band} $${poll.costUsd.toFixed(3)}`;
  });
}

const timetableOf = (times: Times) => ({
  scheduledOut: times.scheduledOut,
  scheduledOff: times.scheduledOff,
  scheduledOn: times.scheduledOn,
  scheduledIn: times.scheduledIn,
});

const shift = (time: Date | null, ms: number) =>
  time === null ? null : new Date(time.getTime() + ms);

/**
 * What the provider says when a change is first known at `from` (from T):
 * the timetable stays, the estimates and what happens follow `after`'s times.
 */
export function changing(length: number, from: number, after: (times: Times) => Times) {
  const before = onTime(scheduled(length));
  const later = onTime(after(scheduled(length)));
  return (now: Date): Observed => {
    if (now.getTime() < T + from) {
      return before(now);
    }
    const times = { ...later(now).times, ...timetableOf(scheduled(length)) };
    return { times, phase: phaseOf({ times, cancelled: false, diverted: false }) };
  };
}

/** Every time moved by `ms` (a delay, or earlier with a negative one). */
export const moved =
  (ms: number) =>
  (times: Times): Times => ({
    ...times,
    scheduledOut: shift(times.scheduledOut, ms),
    scheduledOff: shift(times.scheduledOff, ms),
    scheduledOn: shift(times.scheduledOn, ms),
    scheduledIn: shift(times.scheduledIn, ms),
  });

/** Landing (and the gate) `ms` sooner. */
export const landingSooner =
  (ms: number) =>
  (times: Times): Times => ({
    ...times,
    scheduledOn: shift(times.scheduledOn, -ms),
    scheduledIn: shift(times.scheduledIn, -ms),
  });

/** A 3 h flight that never leaves the gate: its estimates stay, nothing happens. */
export function neverLeaves(now: Date): Observed {
  const { times } = onTime(scheduled(3 * 60 * 60_000))(now);
  return {
    times: { ...times, actualOut: null, actualOff: null, actualOn: null, actualIn: null },
    phase: 'scheduled',
  };
}

/** A 3 h flight that takes off and is never seen landing. */
export function neverLands(now: Date): Observed {
  const { times } = onTime(scheduled(3 * 60 * 60_000))(now);
  return { times: { ...times, actualOn: null, actualIn: null }, phase: 'en_route' };
}

/**
 * A 3 h flight that lands on time (T+2:52) and never gets a gate-arrival
 * time: FlightAware has no gate feed for some flights.
 */
export function neverAtGate(now: Date): Observed {
  const { times } = onTime(scheduled(3 * 60 * 60_000))(now);
  const withoutIn = { ...times, actualIn: null };
  return {
    times: withoutIn,
    phase: phaseOf({ times: withoutIn, cancelled: false, diverted: false }),
  };
}

/** When a life's poll by `band` were, in order. */
export const pollsBy = (life: Life, band: string): Date[] =>
  life.polls.filter((poll) => poll.band === band).map((poll) => poll.at);

/** The plan the poller makes after polling at `now`, from what the provider says then. */
export const planAt = (observe: (now: Date) => Observed, now: number, schedule?: PollSchedule) =>
  nextPoll({ ...observe(at(now)), now: at(now), lastPolledAt: at(now) }, schedule);
