import { departureOf, type Times } from '../providers/observation.js';
import { clockOf, hours, minutes } from '../time.js';
import type { AlertPayload } from './alerts.js';
import { type PushView, titleOf } from './view.js';

// The check-in reminder, as plain functions (checkin.spec.ts): one alert per
// saved flight per device, 5 minutes before check-in opens a day before it's
// booked to leave, as most airlines open it (docs/PUSH-CONTRACT.md,
// "Check-in reminders"). AeroAPI doesn't say when an airline's check-in
// opens, so it's a day before the schedule, whatever the airline.

/** When check-in opens, before its scheduled departure. */
const CHECKIN_OPENS_MS = hours(24);
/** How long before check-in opens a flight's reminder is due. */
const CHECKIN_LEAD_MS = minutes(5);
/** How long before its scheduled departure a flight's reminder is due. */
export const CHECKIN_BEFORE_MS = CHECKIN_OPENS_MS + CHECKIN_LEAD_MS;
/** Too close to departure for one: the Live Activity starts at 3 hours (activity.ts) and says it instead. */
export const CHECKIN_LATEST_MS = hours(3);

/** When it's booked to leave: the gate schedule, else the runway's. The airline's check-in goes by it. */
export const scheduledDepartureOf = (times: Times): Date | null =>
  times.scheduledOut ?? times.scheduledOff;

/**
 * Whether a flight's reminder is due: it hasn't left (scheduled, not
 * cancelled or on its way) and is booked to leave within 24 hours 5 minutes,
 * more than 3 hours from now. A flight saved inside the window gets one when
 * it's saved.
 */
export function inCheckinWindow(view: Pick<PushView, 'phase' | 'times'>, now: Date): boolean {
  const scheduled = scheduledDepartureOf(view.times);
  if (view.phase !== 'scheduled' || scheduled === null) {
    return false;
  }
  const until = scheduled.getTime() - now.getTime();
  return until <= CHECKIN_BEFORE_MS && until > CHECKIN_LATEST_MS;
}

/** "in 24 hours", "in 5 hours": how far off departure is, to the nearest hour. */
function inHours(departs: Date, now: Date): string {
  const count = Math.max(1, Math.round((departs.getTime() - now.getTime()) / hours(1)));
  return `in ${String(count)} ${count === 1 ? 'hour' : 'hours'}`;
}

/** "Check-in opens in 5 minutes", or "Check-in is open" once a day before the schedule is past. */
function opening(scheduled: Date | null, now: Date): string {
  const until = scheduled === null ? 0 : scheduled.getTime() - CHECKIN_OPENS_MS - now.getTime();
  if (until <= 0) {
    return 'Check-in is open';
  }
  const count = Math.ceil(until / minutes(1));
  return `Check-in opens in ${String(count)} ${count === 1 ? 'minute' : 'minutes'}`;
}

/**
 * "UA 60 · SFO to MEL" / "Check-in opens in 5 minutes. Departs 10:30 PM, in
 * 24 hours.": when it opens by the schedule, then the best departure time
 * the server has (an estimate once there is one), in the origin's zone.
 */
export function checkinAlert(view: PushView, now: Date): AlertPayload {
  const scheduled = scheduledDepartureOf(view.times);
  const departs = departureOf(view.times) ?? scheduled ?? now;
  return {
    aps: {
      alert: {
        title: titleOf(view),
        body: `${opening(scheduled, now)}. Departs ${clockOf(departs, view.origin.timeZone)}, ${inHours(departs, now)}.`,
      },
      sound: 'default',
      'thread-id': view.flightId,
      'interruption-level': 'active',
    },
    flightId: view.flightId,
  };
}
