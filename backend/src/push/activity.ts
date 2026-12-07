import { z } from 'zod';

import { isDownWithoutGate } from '../flights/phase.js';
import { type PollSchedule, SHIPPED_SCHEDULE } from '../flights/poll-schedule.js';
import { nextPoll } from '../flights/polling.js';

// The services that build these payloads inject the running schedule from here.
export { POLL_SCHEDULE, type PollSchedule } from '../flights/poll-schedule.js';
import { arrivalOf, departureOf } from '../providers/observation.js';
import { clockOf, hours, minutes } from '../time.js';
import { connectionOf, ConnectionSchema } from './connection.js';
import { inTheAirStaleAt, underway } from './in-the-air.js';
import { codeOf, type PushAirport, type PushView, titleOf } from './view.js';
import { asIs, type ToReal, worldClockOf, WorldClockSchema } from './world-clock.js';
/** A data source's own time (Clock's Warp), as world-clock.ts reads it. */
type Warp = Parameters<typeof worldClockOf>[0];

// How a state differs from the last sent: state-diff.ts.
export { changedKeys, priorityOf, sameState } from './state-diff.js';

// Live Activities, as plain functions (activity.spec.ts): the attributes and
// content state the iPhone app's FlightAttributes decodes, when one starts
// and ends, and how urgent an update is (PUSH-CONTRACT.md). Every time is
// whole seconds since 1970, a JSON number, as ActivityKit decodes it: the
// flight's in its data source's time, the aps fields iOS acts on in real time
// (world-clock.ts).

const time = z.number().int().nullable();
const text = z.string().nullable();

/** What the widget shows, worked out from these. Kept as live_activities.last_state. */
const ContentStateSchema = z.object({
  phase: z.string(),
  departs: time,
  departsScheduled: time,
  arrives: time,
  arrivesScheduled: time,
  takeoff: time,
  landing: time,
  departed: z.boolean(),
  airborne: z.boolean(),
  landed: z.boolean(),
  arrived: z.boolean(),
  originTimeZone: z.string(),
  arrivalTimeZone: z.string(),
  departureGate: text,
  departureTerminal: text,
  arrivalGate: text,
  arrivalTerminal: text,
  baggage: text,
  divertedTo: text,
  observedAt: z.number().int(),
  /** The data source's clock, when it's on its own time (WorldClock); absent on the real clock. */
  clock: WorldClockSchema.optional(),
  /** The next saved flight out of where it lands (connection.ts); absent when there's none. */
  connection: ConnectionSchema.nullable().optional(),
});
export type ContentState = z.infer<typeof ContentStateSchema>;

/** A stored content state, or null if there's none (or it isn't one). */
export const stateFrom = (stored: unknown): ContentState | null =>
  ContentStateSchema.safeParse(stored).data ?? null;

const seconds = (at: Date | null): number | null =>
  at === null ? null : Math.floor(at.getTime() / 1000);

const cityOf = (airport: PushAirport) => airport.city ?? codeOf(airport);

/** Fixed for the activity's life. */
export function attributesOf(view: PushView) {
  return {
    flightId: view.flightId,
    airline: view.airlineIata ?? view.airlineIcao,
    airlineIcao: view.airlineIcao,
    number: view.number,
    origin: codeOf(view.origin),
    destination: codeOf(view.destination),
    cities: `${cityOf(view.origin)} to ${cityOf(view.destination)}`,
  };
}

/** The widget's state; `warp` the flight's data source's, when it's on its own time (Clock.warpOf). */
export function contentStateOf(view: PushView, warp?: Warp): ContentState {
  const { times } = view;
  const connection = connectionOf(view);
  return {
    phase: view.phase.toUpperCase(),
    // Gate times, actual else estimated else scheduled; runway ones without them.
    departs: seconds(departureOf(times)),
    departsScheduled: seconds(times.scheduledOut ?? times.scheduledOff),
    arrives: seconds(arrivalOf(times)),
    arrivesScheduled: seconds(times.scheduledIn ?? times.scheduledOn),
    takeoff: seconds(times.actualOff ?? times.estimatedOff ?? times.scheduledOff),
    landing: seconds(times.actualOn ?? times.estimatedOn ?? times.scheduledOn),
    departed: times.actualOut !== null || times.actualOff !== null,
    airborne: times.actualOff !== null && times.actualOn === null,
    landed: times.actualOn !== null,
    arrived: times.actualIn !== null,
    originTimeZone: view.origin.timeZone,
    arrivalTimeZone: (view.divertedTo ?? view.destination).timeZone,
    departureGate: view.depGate,
    departureTerminal: view.depTerminal,
    arrivalGate: view.arrGate,
    arrivalTerminal: view.arrTerminal,
    baggage: view.baggage,
    divertedTo: view.divertedTo === null ? null : codeOf(view.divertedTo),
    observedAt: seconds(view.observedAt) ?? 0,
    ...(warp === undefined ? {} : { clock: worldClockOf(warp) }),
    ...(connection === null ? {} : { connection }),
  };
}

const START_BEFORE_MS = hours(3);
const START_AFTER_MS = minutes(30);

/**
 * Whether a push-to-start is due: not gone, its best departure within 3 hours
 * (and not 30 minutes past), or on its way (a flight saved, or a phone
 * registered, after it left).
 */
export function inStartWindow(view: Pick<PushView, 'phase' | 'times'>, now: Date): boolean {
  if (underway(view.phase)) {
    return true;
  }
  const departs = departureOf(view.times);
  if (view.phase !== 'scheduled' || departs === null) {
    return false;
  }
  const until = departs.getTime() - now.getTime();
  return until <= START_BEFORE_MS && until >= -START_AFTER_MS;
}

/** "Departs 9:35 AM from gate B15", for the push-to-start's alert; "Arrives 10:55 AM" once it's on its way. */
export function startBodyOf(view: PushView): string {
  if (underway(view.phase)) {
    const arrives = arrivalOf(view.times);
    const zone = (view.divertedTo ?? view.destination).timeZone;
    return arrives === null ? 'On its way' : `Arrives ${clockOf(arrives, zone)}`;
  }
  const departs = departureOf(view.times);
  const when =
    departs === null ? 'Departs soon' : `Departs ${clockOf(departs, view.origin.timeZone)}`;
  return view.depGate === null ? when : `${when} from gate ${view.depGate}`;
}

/**
 * Whether the activity ends now: at the gate (dismissed an hour after it got
 * there), down an hour with still no gate time (phase.ts, isDownWithoutGate:
 * dismissed an hour after that, as if it had reached the gate then), or
 * cancelled (four hours from now).
 */
export function endOf(
  view: Pick<PushView, 'phase' | 'times'>,
  now: Date,
  schedule: PollSchedule = SHIPPED_SCHEDULE,
): { reason: 'arrived' | 'cancelled'; dismissal: Date } | undefined {
  const { actualIn, actualOn } = view.times;
  if (actualIn !== null) {
    return { reason: 'arrived', dismissal: new Date(actualIn.getTime() + hours(1)) };
  }
  if (actualOn !== null && isDownWithoutGate(view.phase, view.times, now, schedule)) {
    const given = actualOn.getTime() + minutes(schedule.taxiInStopAfter);
    return { reason: 'arrived', dismissal: new Date(given + hours(1)) };
  }
  if (view.phase === 'cancelled') {
    return { reason: 'cancelled', dismissal: new Date(now.getTime() + hours(4)) };
  }
  return undefined;
}

/** When the widget should show its state as old: the next poll, and 15 minutes (the data source's), on the real clock. */
export const staleDateOf = (nextPollAt: Date | null, toReal: ToReal = asIs): number | null =>
  nextPollAt === null ? null : seconds(toReal(new Date(nextPollAt.getTime() + minutes(15))));

/**
 * The poll a flight's tracking row is about to be given, right after an
 * ingest whose caller plans the next poll once it's done (a poll:
 * leg-poller.service.ts): polling.ts's plan from the state just written,
 * the same rule and inputs the poller stores. Anywhere else a push's
 * stale-date is from the next poll as stored (PushView.nextPollAt).
 */
export const plannedNow = (
  view: Pick<PushView, 'phase' | 'times'>,
  now: Date,
  schedule: PollSchedule = SHIPPED_SCHEDULE,
): Date | null =>
  nextPoll({ phase: view.phase, times: view.times, now, lastPolledAt: now }, schedule).at;

/**
 * The furthest ahead of now an aps date goes: iOS dismisses an ended
 * activity within 4 hours anyway, and a paused data source's next moment is never
 * (Clock.realAt), which mustn't reach iOS as a date.
 */
const MOST_AHEAD = hours(4);

const capped = (at: number, now: Date): number =>
  Math.min(at, seconds(new Date(now.getTime() + MOST_AHEAD)) ?? at);

/**
 * A push's stale-date (real seconds, `now` the push's real time): the next
 * poll and 15 minutes, and on its way no later than 15 minutes after the
 * push (in-the-air.ts); none once polling stops on the ground.
 */
export function staleDateFor(
  view: Pick<PushView, 'phase' | 'times'>,
  nextPollAt: Date | null,
  now: Date,
  toReal: ToReal = asIs,
): number | null {
  const stale = [staleDateOf(nextPollAt, toReal), inTheAirStaleAt(view, now)].filter(
    (each) => each !== null,
  );
  return stale.length === 0 ? null : capped(Math.min(...stale), now);
}

const withStale = (view: PushView, nextPollAt: Date | null, toReal: ToReal, now: Date) => {
  const stale = staleDateFor(view, nextPollAt, now, toReal);
  return stale === null ? {} : { 'stale-date': stale };
};

/**
 * A push-to-start; `now` the real time (its timestamp), `nextPollAt` the
 * flight's next poll in its data source's time (its stale-date is that and 15
 * minutes, put on the real clock by `toReal`).
 */
export function startPayload(
  view: PushView,
  state: ContentState,
  now: Date,
  nextPollAt: Date | null,
  toReal: ToReal = asIs,
) {
  return {
    aps: {
      timestamp: seconds(now),
      event: 'start',
      // iOS 18 and later hand the app the started activity's update token
      // only when the start asks for one.
      'input-push-token': 1,
      'attributes-type': 'FlightAttributes',
      attributes: attributesOf(view),
      'content-state': state,
      ...withStale(view, nextPollAt, toReal, now),
      alert: { title: titleOf(view), body: startBodyOf(view) },
    },
  };
}

/**
 * A push-to-start as a follower gets it (docs/PUSH-CONTRACT.md, "Friends'
 * flights"): its alert says whose flight it is, and its attributes carry
 * `sharedBy` (the sharer's name, and `sharedById`) for the Live Activity to
 * show; the app's FlightAttributes reads them if it knows them.
 */
export function friendsStart(
  payload: ReturnType<typeof startPayload>,
  friend: { id: string; name: string },
) {
  const { aps } = payload;
  return {
    ...payload,
    aps: {
      ...aps,
      attributes: { ...aps.attributes, sharedBy: friend.name, sharedById: friend.id },
      alert: { ...aps.alert, title: `${friend.name}’s flight · ${aps.alert.title}` },
    },
    followed: true,
    sharedBy: friend,
  };
}

/** An update; `now` and `nextPollAt` as startPayload's. */
export function updatePayload(
  view: PushView,
  state: ContentState,
  now: Date,
  nextPollAt: Date | null,
  toReal: ToReal = asIs,
) {
  return {
    aps: {
      timestamp: seconds(now),
      event: 'update',
      'content-state': state,
      ...withStale(view, nextPollAt, toReal, now),
    },
  };
}

/** An end; `now` the real time, `dismissal` in the data source's time (put on the real clock by `toReal`). */
export function endPayload(state: ContentState, now: Date, dismissal: Date, toReal: ToReal = asIs) {
  return {
    aps: {
      timestamp: seconds(now),
      event: 'end',
      'content-state': state,
      'dismissal-date': capped(seconds(toReal(dismissal)) ?? 0, now),
    },
  };
}
