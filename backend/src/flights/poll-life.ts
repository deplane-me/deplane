import { departureOf, type Times } from '../providers/observation.js';
import { type Endpoint, priceOf } from '../providers/usage/prices.js';
import { hours, minutes } from '../time.js';
import { type Phase, phaseOf } from './phase.js';
import { type Airport, type PollSchedule, SHIPPED_SCHEDULE } from './poll-schedule.js';
import { conditionsDue, followsInbound, isFarOut, nextPoll } from './polling.js';

// A flight's whole life under a schedule, poll by poll, as the poller would
// make it: what each poll asks for and what it costs. The spec, docs/server.md's
// sums and `npm run schedule` all come from here, so a proposed table can be
// costed before it ships.

export interface Observed {
  phase: Phase;
  times: Times;
}

interface LifePoll {
  at: Date;
  /** The band and rule that made it due. */
  band: string;
  reason: string;
  calls: { endpoint: Endpoint; what: string }[];
  costUsd: number;
}

export interface Life {
  polls: LifePoll[];
  calls: number;
  costUsd: number;
}

export interface LifeOptions {
  /** When it was saved: 10 days before departure unless said. */
  savedAt?: Date;
  /** When its plane's inbound flight reaches the gate: an hour before departure unless said; null for none. */
  inboundIn?: Date | null;
  /** What the provider says at an instant: on time, unless said (a delay, say). */
  observe?: (now: Date) => Observed;
}

/** One airport's conditions: its delays. */
const CONDITIONS: [Endpoint, string][] = [['/airports/{id}/delays', 'delays']];

const round = (usd: number) => Math.round(usd * 10_000) / 10_000;

type Call = LifePoll['calls'][number];

const TIMETABLE: Call = { endpoint: '/schedules/{date_start}/{date_end}', what: 'the timetable' };
const FLIGHT: Call = { endpoint: '/flights/{ident}', what: 'the flight' };

/** These airports' conditions: one call each. */
const conditionsCalls = (airports: Airport[]): Call[] =>
  airports.flatMap((airport) =>
    CONDITIONS.map(([endpoint, what]) => ({ endpoint, what: `${airport} ${what}` })),
  );

/** The plane flying in, from 6 hours out: its day once, then its flight at each poll until it's in. */
function inboundCalls(inboundIn: Date | null) {
  let fetched = false;
  let knownIn = inboundIn === null;
  return (state: Observed, now: Date): Call[] => {
    if (inboundIn === null || !followsInbound(state.phase, state.times, now)) {
      return [];
    }
    let calls: Call[] = [];
    if (!fetched) {
      calls = [{ endpoint: '/flights/{ident}', what: 'the aircraft’s day' }];
    } else if (!knownIn) {
      calls = [{ endpoint: '/flights/{ident}', what: 'the inbound flight' }];
    }
    fetched = true;
    knownIn = now >= inboundIn;
    return calls;
  };
}

/**
 * What the provider says about an on-time flight at `now`: the timetable's
 * times, estimates from when live data exists, actual times as they pass.
 */
export function onTime(scheduled: Times, schedule: PollSchedule = SHIPPED_SCHEDULE) {
  return (now: Date): Observed => {
    const departure = departureOf(scheduled);
    const live =
      departure !== null &&
      now.getTime() >= departure.getTime() - minutes(schedule.departure.liveFrom);
    const passed = (time: Date | null) => (time !== null && now >= time ? time : null);
    const times: Times = {
      ...scheduled,
      estimatedOut: live ? scheduled.scheduledOut : null,
      estimatedOff: live ? scheduled.scheduledOff : null,
      estimatedOn: live ? scheduled.scheduledOn : null,
      estimatedIn: live ? scheduled.scheduledIn : null,
      actualOut: passed(scheduled.scheduledOut),
      actualOff: passed(scheduled.scheduledOff),
      actualOn: passed(scheduled.scheduledOn),
      actualIn: passed(scheduled.scheduledIn),
    };
    return { times, phase: phaseOf({ times, cancelled: false, diverted: false }) };
  };
}

/**
 * Every poll of a flight from when it's saved until polling stops, with its
 * calls: the timetable far out, the flight after, the inbound plane from
 * 6 hours out (its day once, then its flight until it's in), and the
 * airports' conditions where a band says. `times` are its scheduled times.
 */
export function lifeOf(
  times: Times,
  schedule: PollSchedule = SHIPPED_SCHEDULE,
  options: LifeOptions = {},
): Life {
  const departure = departureOf(times);
  if (departure === null) {
    return { polls: [], calls: 0, costUsd: 0 };
  }
  const observe = options.observe ?? onTime(times, schedule);
  const inbound = inboundCalls(
    options.inboundIn === undefined ? new Date(departure.getTime() - hours(1)) : options.inboundIn,
  );
  let now = options.savedAt ?? new Date(departure.getTime() - hours(24 * 10));
  let state = observe(now);
  // Saving it from a search result asks nothing more; its first poll is planned.
  let plan = nextPoll({ ...state, now, lastPolledAt: null }, schedule);
  let lastPolledAt: Date | null = null;
  const polls: LifePoll[] = [];
  while (plan.at !== null && polls.length < 1000) {
    now = plan.at;
    // The poll asks what the plan before it expects: the timetable far out, the live flight after.
    const asked = isFarOut(state.times, now, schedule) ? TIMETABLE : FLIGHT;
    state = observe(now);
    const airports = conditionsDue({ ...state, now, lastPolledAt }, schedule);
    const calls = [asked, ...inbound(state, now), ...conditionsCalls(airports)];
    const costUsd = round(calls.reduce((sum, call) => sum + priceOf(call.endpoint, 1), 0));
    polls.push({ at: now, band: plan.band, reason: plan.reason, calls, costUsd });
    lastPolledAt = now;
    plan = nextPoll({ ...state, now, lastPolledAt: now }, schedule);
  }
  return {
    polls,
    calls: polls.reduce((sum, poll) => sum + poll.calls.length, 0),
    costUsd: round(polls.reduce((sum, poll) => sum + poll.costUsd, 0)),
  };
}
