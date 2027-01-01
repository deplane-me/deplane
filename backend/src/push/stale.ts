import { type PollSchedule, SHIPPED_SCHEDULE } from '../flights/poll-schedule.js';
import { nextPoll } from '../flights/polling.js';
import { hours, minutes } from '../time.js';
import type { ContentState } from './activity.js';
import { cardMoments, doorsShut } from './card-moments.js';
import { inTheAirStaleAt } from './in-the-air.js';
import type { PushView } from './view.js';
import { asIs, type ToReal } from './world-clock.js';

// When a Live Activity's push goes stale, as plain functions (stale.spec.ts):
// iOS draws the activity again then, once.

/** Whole seconds since 1970, as ActivityKit decodes a time. */
export const seconds = (at: Date | null): number | null =>
  at === null ? null : Math.floor(at.getTime() / 1000);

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

export const capped = (at: number, now: Date): number =>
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

/** The moments its card changes by itself (card-moments.ts), on the real clock. */
export const realMoments = (
  view: Pick<PushView, 'airlineIcao'>,
  state: ContentState,
  toReal: ToReal = asIs,
): Date[] =>
  cardMoments(state, doorsShut(view.airlineIcao)).map((each) => toReal(new Date(each * 1000)));

/** Stale as staleDateFor says, and no later than its card's next change: iOS draws it again then. */
export const withStale = (
  view: PushView,
  state: ContentState,
  nextPollAt: Date | null,
  toReal: ToReal,
  now: Date,
) => {
  const next = realMoments(view, state, toReal)
    .filter((each) => each > now)
    .map((each) => capped(Math.ceil(each.getTime() / 1000), now));
  const stale = staleDateFor(view, nextPollAt, now, toReal);
  const all = stale === null ? next : [stale, ...next];
  return all.length === 0 ? {} : { 'stale-date': Math.min(...all) };
};
