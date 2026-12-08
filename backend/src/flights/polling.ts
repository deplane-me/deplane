import { arrivalOf, departureOf, type Times } from '../providers/observation.js';
import { hours, minutes } from '../time.js';
import { isDownWithoutGate, isFinished, LANDED_NO_GATE, type Phase } from './phase.js';
import {
  type Airport,
  type Band,
  type Overdue,
  type PollSchedule,
  SHIPPED_SCHEDULE,
} from './poll-schedule.js';

// When to ask the provider about a saved flight next: one plain function of
// its phase and times, read through the schedule table (poll-schedule.ts),
// so the cost of a flight can be worked out (poll-life.ts, docs/server.md). It
// plans from the best times known now (estimated over scheduled), worked out
// afresh after every poll: a departure that slips moves the flight back into
// a sparser band, one brought forward tightens it, and a poll is never
// planned past the start of the next band. These are the only times the
// provider is asked about a flight: a read only shows what they stored.

export interface PollInput {
  phase: Phase;
  times: Times;
  now: Date;
  lastPolledAt: Date | null;
}

export interface PollPlan {
  /** null: stop polling, it's over. */
  at: Date | null;
  reason: string;
  /** The schedule's band (or rule) it was planned by, for comparing tables in the audit trail. */
  band: string;
}

const after = (now: Date, ms: number) => new Date(now.getTime() + ms);
const earliest = (...dates: Date[]) => new Date(Math.min(...dates.map((date) => date.getTime())));

/** "10 min", "6 h", "1 h 30 min". */
function spoken(count: number): string {
  const whole = Math.floor(count / 60);
  const rest = Math.round(count % 60);
  if (whole === 0) {
    return `${String(rest)} min`;
  }
  return rest === 0 ? `${String(whole)} h` : `${String(whole)} h ${String(rest)} min`;
}

export function nextPoll(input: PollInput, schedule: PollSchedule = SHIPPED_SCHEDULE): PollPlan {
  const { phase, times, now } = input;
  if (isDownWithoutGate(phase, times, now, schedule)) {
    const reason = `down ${spoken(schedule.taxiInStopAfter)} and no gate time: stopped`;
    return { at: null, reason, band: LANDED_NO_GATE };
  }
  if (isFinished(phase, times, now, schedule)) {
    // One more look after it reaches the gate, for the baggage belt; none
    // once it's been there so long the belt is over (saved after it got in).
    const lastLook =
      times.actualIn === null ? null : after(times.actualIn, minutes(schedule.belt.after));
    const looked =
      input.lastPolledAt !== null && lastLook !== null && input.lastPolledAt >= lastLook;
    const tooLate =
      times.actualIn !== null && now >= after(times.actualIn, minutes(schedule.belt.until));
    if (phase === 'arrived' && tooLate) {
      const reason = `at the gate over ${spoken(schedule.belt.until)}: no look for the belt`;
      return { at: null, reason, band: 'finished' };
    }
    if (phase === 'arrived' && lastLook !== null && !looked) {
      return {
        at: earliest(lastLook, after(now, minutes(schedule.belt.within))),
        reason: 'one last look, for the belt',
        band: 'belt',
      };
    }
    return { at: null, reason: `finished (${phase})`, band: 'finished' };
  }
  if (phase === 'departed') {
    return every(now, schedule.taxiOut, 'taxiing out', 'taxi-out');
  }
  if (phase === 'landed') {
    // Never planned past the hour it's given up at with no gate time (above).
    const stop = after(times.actualOn ?? now, minutes(schedule.taxiInStopAfter));
    const plan = every(now, schedule.taxiIn, 'taxiing in', 'taxi-in');
    return { ...plan, at: earliest(after(now, minutes(schedule.taxiIn)), stop) };
  }
  if (phase === 'diverted') {
    return every(now, schedule.diverted, 'diverted', 'diverted');
  }
  return phase === 'en_route'
    ? enRoute(times, now, schedule)
    : beforeDeparture(times, now, schedule);
}

const every = (now: Date, count: number, what: string, band: string): PollPlan => ({
  at: after(now, minutes(count)),
  reason: `${what}: every ${spoken(count)}`,
  band,
});

/** In one of `bands` before `mark` (`left` ms to go, inside the first band): its plan. */
function inBands(bands: Band[], mark: Date, left: number, now: Date, what: string): PollPlan {
  const band = bands.find((each) => left > minutes(each.until)) ?? bands.at(-1);
  if (band === undefined) {
    return { at: mark, reason: what, band: 'none' };
  }
  const end = new Date(mark.getTime() - minutes(band.until));
  const span =
    band.until === 0
      ? `the last ${spoken(band.from)} before ${what}`
      : `${spoken(band.from)} to ${spoken(band.until)} before ${what}`;
  if (band.every === undefined) {
    return {
      at: end,
      reason: `${span}: one look, then ${spoken(band.until)} before`,
      band: band.name,
    };
  }
  return {
    at: earliest(after(now, minutes(band.every)), end),
    reason: `${span}: every ${spoken(band.every)}`,
    band: band.name,
  };
}

/** Past `mark` by `late` ms with nothing happening: backing off, then stopping. */
function overdue(
  steps: Overdue[],
  stopAfter: number,
  mark: Date,
  late: number,
  now: Date,
  what: string,
): PollPlan {
  if (late >= minutes(stopAfter)) {
    return {
      at: null,
      reason: `${what} ${spoken(stopAfter)} ago and still nothing: stopped`,
      band: 'given-up',
    };
  }
  // The table's first step starts at 0 (poll-schedule.ts checks), so one always applies.
  const index = Math.max(
    0,
    steps.findLastIndex((step) => late >= minutes(step.after)),
  );
  const step = steps[index];
  if (step === undefined) {
    return { at: null, reason: `${what}: no overdue steps in the schedule`, band: 'none' };
  }
  const next = steps[index + 1];
  const at = after(now, minutes(step.every));
  return {
    at: next === undefined ? at : earliest(at, after(mark, minutes(next.after))),
    reason:
      step.after === 0
        ? `${what}, not yet: every ${spoken(step.every)}`
        : `${what} over ${spoken(step.after)} ago, not yet: every ${spoken(step.every)}`,
    band: step.name,
  };
}

/** Where it lands, as best known now. */
const landingOf = (times: Times): Date | null =>
  times.estimatedOn ?? times.scheduledOn ?? arrivalOf(times);

function enRoute(times: Times, now: Date, schedule: PollSchedule): PollPlan {
  const plan = schedule.enRoute;
  const landing = landingOf(times);
  if (landing === null) {
    return every(now, plan.noEstimate, 'in the air, no landing estimate', 'no-estimate');
  }
  const left = landing.getTime() - now.getTime();
  const first = plan.bands[0];
  if (first !== undefined && left > minutes(first.from)) {
    const approach = new Date(landing.getTime() - minutes(first.from));
    const look = midFlightLook(times, landing, now, schedule);
    if (look !== null && look < approach) {
      return {
        at: look,
        reason: `in the air: one look ${String(plan.midFlight.at * 100)}% of the way, for the landing estimate`,
        band: 'mid-flight',
      };
    }
    return {
      at: approach,
      reason: `in the air: nothing until ${spoken(first.from)} before landing`,
      band: 'cruise',
    };
  }
  if (left > 0) {
    return inBands(plan.bands, landing, left, now, 'landing');
  }
  return overdue(plan.overdue, plan.stopAfter, landing, -left, now, 'due to land');
}

/**
 * On a long flight, one look part of the way (for the landing estimate,
 * which moves most in the air): the approach looks are planned from it, so
 * a landing that moves earlier still gets them. Planned only from a poll in
 * the first half of the way to it (the first look after take-off, say), so
 * a landing estimate that slips at that look doesn't plan another.
 */
function midFlightLook(times: Times, landing: Date, now: Date, schedule: PollSchedule) {
  const { minFlight, at } = schedule.enRoute.midFlight;
  const off = times.actualOff ?? times.estimatedOff ?? times.scheduledOff;
  if (off === null) {
    return null;
  }
  const flight = landing.getTime() - off.getTime();
  const look = new Date(off.getTime() + flight * at);
  const planFrom = off.getTime() + (flight * at) / 2;
  return flight > minutes(minFlight) && now.getTime() < planFrom ? look : null;
}

function beforeDeparture(times: Times, now: Date, schedule: PollSchedule): PollPlan {
  const plan = schedule.departure;
  const departure = departureOf(times);
  if (departure === null) {
    return every(now, plan.noTimes, 'no times yet', 'no-times');
  }
  const left = departure.getTime() - now.getTime();
  const firstLive = plan.bands[0]?.from ?? plan.liveFrom;
  if (left > minutes(firstLive)) {
    // The timetable may change, but checking it costs $0.02: only at the
    // timetable marks, however far out it was saved, then live.
    const checks = [...plan.timetableBefore, firstLive]
      .map((before) => new Date(departure.getTime() - minutes(before)))
      .filter((check) => check > now);
    return {
      at: checks[0] ?? new Date(departure.getTime() - minutes(firstLive)),
      reason: `far out: the timetable ${plan.timetableBefore.map((each) => spoken(each)).join(' and ')} before, then live from ${spoken(firstLive)}`,
      band: 'far-out',
    };
  }
  if (left > 0) {
    return inBands(plan.bands, departure, left, now, 'departure');
  }
  return overdue(plan.overdue, plan.stopAfter, departure, -left, now, 'due out');
}

/**
 * Which airports' conditions this poll fetches: those of each band it is the
 * first poll in (its start passed since the poll before, `lastPolledAt`), by
 * the times as they are now, while the flight is still to leave (departure's
 * bands) or in the air (landing's). None while `conditions.enabled` is off.
 */
export function conditionsDue(
  input: PollInput,
  schedule: PollSchedule = SHIPPED_SCHEDULE,
): Airport[] {
  const { phase, times, now, lastPolledAt } = input;
  const [mark, bands] =
    phase === 'scheduled'
      ? [departureOf(times), schedule.departure.bands]
      : phase === 'en_route'
        ? [landingOf(times), schedule.enRoute.bands]
        : [null, []];
  const due = new Set<Airport>();
  if (mark !== null && schedule.conditions.enabled) {
    for (const band of bands) {
      const start = new Date(mark.getTime() - minutes(band.from));
      const crossed = start <= now && (lastPolledAt === null || lastPolledAt < start);
      for (const airport of crossed ? band.conditions : []) {
        due.add(airport);
      }
    }
  }
  return (['origin', 'destination'] as const).filter((airport) => due.has(airport));
}

/** Whether the next poll should fetch the timetable (far out, no live data yet). */
export const isFarOut = (
  times: Times,
  now: Date,
  schedule: PollSchedule = SHIPPED_SCHEDULE,
): boolean => {
  const departure = departureOf(times);
  return (
    departure !== null && departure.getTime() - now.getTime() > minutes(schedule.departure.liveFrom)
  );
};

/** Whether to follow the inbound aircraft: not left yet, and within 6 hours. */
export const followsInbound = (phase: Phase, times: Times, now: Date): boolean => {
  const departure = departureOf(times);
  return (
    phase === 'scheduled' && departure !== null && departure.getTime() - now.getTime() <= hours(6)
  );
};

/** The span to fetch the aircraft's legs over: the 18 hours up to departure. */
export function aircraftDayOf(times: Times): { from: Date; to: Date } | null {
  const departure = departureOf(times);
  return departure === null
    ? null
    : { from: new Date(departure.getTime() - hours(18)), to: departure };
}

export { isFinished, LANDED_NO_GATE } from './phase.js';
export { type Airport, POLL_SCHEDULE, type PollSchedule } from './poll-schedule.js';
