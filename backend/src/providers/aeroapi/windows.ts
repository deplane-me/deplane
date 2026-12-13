import { days, minutes, utcWindowOf, windowOverlaps } from '../../time.js';
import type { Observed, Times } from '../observation.js';

// What AeroAPI's endpoints cover, by instants. /flights/{ident}: about 10
// days back and 2 ahead, from now; it answers a bound past either with HTTP
// 400 INVALID_ARGUMENT ("time is too far in the future (limit: 2 days)"),
// so the bounds sent are kept inside them, with a margin for our clock and
// theirs. /schedules: 3 months back, a year ahead.
const LIVE_BACK_MS = days(10);
const LIVE_AHEAD_MS = days(2);
const BOUND_MARGIN_MS = minutes(5);
const TIMETABLE_BACK_MS = days(90);
const TIMETABLE_AHEAD_MS = days(365);

export interface Window {
  start: Date;
  end: Date;
}

/**
 * The part of a local date's UTC window (utcWindowOf) that /flights/{ident}
 * takes as bounds at `now`, or null when none of it is.
 */
export function liveWindowOf(localDate: string, now: Date): Window | null {
  const window = utcWindowOf(localDate);
  const at = now.getTime();
  const start = new Date(Math.max(window.start.getTime(), at - LIVE_BACK_MS + BOUND_MARGIN_MS));
  const end = new Date(Math.min(window.end.getTime(), at + LIVE_AHEAD_MS - BOUND_MARGIN_MS));
  return start < end ? { start, end } : null;
}

/**
 * `from` to `to` as /flights/{ident} takes past bounds at `now`: no further
 * back than it reaches, never past now; null when nothing is left.
 */
export function recentWindow(from: Date, to: Date, now: Date): Window | null {
  const at = now.getTime();
  const start = new Date(Math.max(from.getTime(), at - LIVE_BACK_MS + BOUND_MARGIN_MS));
  const end = new Date(Math.min(to.getTime(), at));
  return start < end ? { start, end } : null;
}

/** Whether any of a local date's UTC window is in what /schedules covers at `now`. */
export const hasTimetableAt = (localDate: string, now: Date): boolean =>
  windowOverlaps(localDate, now, TIMETABLE_BACK_MS, TIMETABLE_AHEAD_MS);

const leaves = (times: Times): number | undefined =>
  (times.scheduledOut ?? times.scheduledOff)?.getTime();

/** Whether two answers are the same flight: the same id, else the same number leaving at the same time. */
export function sameFlight(a: Observed, b: Observed): boolean {
  const [x, y] = [a.observation, b.observation];
  if (x.externalId !== null && x.externalId === y.externalId) {
    return true;
  }
  return (
    x.airlineIcao === y.airlineIcao &&
    x.flightNumber === y.flightNumber &&
    leaves(x.times) !== undefined &&
    leaves(x.times) === leaves(y.times)
  );
}
