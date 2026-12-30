import type { Phase } from '../flights/phase.js';
import type { Times } from '../providers/observation.js';
import type { LeavePlan } from '../sourced/gate.js';
import { clockOf, minutes } from '../time.js';
import type { AlertPayload } from './alerts.js';
import { codeOf, type PushView } from './view.js';

// When to leave for the airport, and the alert that says so, as plain
// functions (leave.spec.ts; docs/PUSH-CONTRACT.md, "Leave by"). The phone
// works the travel time out and sends the minutes; the server only counts
// back from the flight, which it knows best.

/** How late the alert may still go (leaveWindowOf): past this, "Leave now" says nothing true. */
export const LEAVE_LATEST_MS = minutes(15);

/**
 * When to leave: `minutesBefore` before the gate departure, by the schedule
 * or the estimate, whichever is earlier. So a delay doesn't move it (the bag
 * drop and security may not move, and a delay can be taken back), while a
 * flight now leaving earlier, or one whose schedule changed, does. Null with
 * neither time.
 */
export function leaveAtOf(
  times: Pick<Times, 'scheduledOut' | 'estimatedOut'>,
  plan: Pick<LeavePlan, 'minutesBefore'>,
): Date | null {
  const out = [times.scheduledOut, times.estimatedOut].flatMap((at) =>
    at === null ? [] : [at.getTime()],
  );
  return out.length === 0 ? null : new Date(Math.min(...out) - minutes(plan.minutesBefore));
}

/** When the alert may go: from the time to leave, until the last moment it's still worth sending. */
export interface LeaveWindow {
  leaveAt: Date;
  until: Date;
}

/**
 * The alert's window: from `leaveAt` until 15 minutes after it, or after the
 * time to leave by the schedule alone when that's later. So an estimate that
 * jumps much earlier, putting `leaveAt` well in the past, still gets its
 * alert, on the next run: late, but it's news. The job, its recheck and
 * `alertsDevice` all go by this. Null with no departure time.
 */
export function leaveWindowOf(
  times: Pick<Times, 'scheduledOut' | 'estimatedOut'>,
  plan: Pick<LeavePlan, 'minutesBefore'>,
): LeaveWindow | null {
  const leaveAt = leaveAtOf(times, plan);
  if (leaveAt === null) {
    return null;
  }
  const bySchedule = leaveAtOf({ ...times, estimatedOut: null }, plan) ?? leaveAt;
  const latest = Math.max(leaveAt.getTime(), bySchedule.getTime()) + LEAVE_LATEST_MS;
  return { leaveAt, until: new Date(latest) };
}

/** Whether the alert can still go: not left, cancelled or diverted, and its window not over. */
export const stillToLeave = (phase: Phase, window: LeaveWindow | null, now: Date): boolean =>
  phase === 'scheduled' && window !== null && now <= window.until;

/** Whether the alert is due now. */
export const leaveDue = (
  phase: Phase,
  window: LeaveWindow | null,
  now: Date,
): window is LeaveWindow =>
  window !== null && window.leaveAt <= now && stillToLeave(phase, window, now);

/** "45 min", "1 hr", "1 hr 35 min". */
function lasting(count: number): string {
  const [hr, min] = [Math.floor(count / 60), count % 60];
  return [hr === 0 ? '' : `${String(hr)} hr`, min === 0 && hr > 0 ? '' : `${String(min)} min`]
    .filter((each) => each !== '')
    .join(' ');
}

/** "just now" (under 5 minutes, or a phone's clock ahead), "12 min ago", "2 hr ago", "3 days ago". */
function ago(at: Date, now: Date): string {
  const min = Math.floor((now.getTime() - at.getTime()) / minutes(1));
  if (min < 5) {
    return 'just now';
  }
  if (min < 60) {
    return `${String(min)} min ago`;
  }
  const hr = Math.floor(min / 60);
  return hr < 48 ? `${String(hr)} hr ago` : `${String(Math.floor(hr / 24))} days ago`;
}

/**
 * "Leave now for JFK" / "DL 123 departs 8:30 AM · 45 min drive, checked 2 hr
 * ago": the best departure time the server has, in the origin's zone, and how
 * old the travel time is, which nobody has looked at since.
 */
export function leaveAlert(view: PushView, plan: LeavePlan, now: Date): AlertPayload {
  const { times, origin } = view;
  const departs = times.estimatedOut ?? times.scheduledOut;
  const when = departs === null ? '' : ` departs ${clockOf(departs, origin.timeZone)}`;
  const travel = `${lasting(plan.travelMinutes)} ${plan.travelMode === 'transit' ? 'by transit' : 'drive'}`;
  return {
    aps: {
      alert: {
        title: `Leave now for ${codeOf(origin)}`,
        body: `${view.airlineIata ?? view.airlineIcao} ${view.number}${when} · ${travel}, checked ${ago(plan.checkedAt, now)}`,
      },
      sound: 'default',
      'thread-id': view.flightId,
      'interruption-level': 'time-sensitive',
    },
    flightId: view.flightId,
  };
}

/** The alert's own collapse id: APNs takes at most 64 characters, and a flight's id is far under. */
export const leaveCollapseId = (flightId: string): string => `leave-${flightId}`.slice(0, 64);
