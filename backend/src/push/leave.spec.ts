import { at, view } from '../../test/support/push-view.js';
import type { LeavePlan } from '../sourced/gate.js';
import {
  leaveAlert,
  leaveAtOf,
  leaveCollapseId,
  leaveDue,
  leaveWindowOf,
  stillToLeave,
} from './leave.js';

// YX 5772 is booked out of the gate at 14:35 UTC on the 28th (9:35 AM in Washington).
const PLAN: LeavePlan = {
  minutesBefore: 120,
  travelMinutes: 45,
  travelMode: 'driving',
  checkedAt: at('10:20'),
};

const leaveAt = (times: Parameters<typeof view>[0]) => leaveAtOf(view(times).times, PLAN);
const windowOf = (times: Parameters<typeof view>[0] = {}) => leaveWindowOf(view(times).times, PLAN);
const dueAt = (clocks: string[], times = {}) =>
  clocks.map((clock) => leaveDue('scheduled', windowOf(times), at(clock)));
const body = (plan: Partial<LeavePlan>, now = at('12:35'), times = {}) =>
  leaveAlert(view(times), { ...PLAN, ...plan }, now).aps.alert.body;

describe('when to leave', () => {
  it('counts back from the gate departure, and a delay doesn’t move it', () => {
    expect(leaveAt({})).toEqual(at('12:35'));
    expect(leaveAt({ estimatedOut: at('16:00') })).toEqual(at('12:35'));
  });

  it('moves with an earlier departure, and with the schedule', () => {
    expect(leaveAt({ estimatedOut: at('14:15') })).toEqual(at('12:15'));
    expect(leaveAt({ scheduledOut: at('17:00') })).toEqual(at('15:00'));
  });

  it('goes by whichever gate time there is, and is nothing with neither', () => {
    expect(leaveAt({ scheduledOut: null, estimatedOut: at('14:40') })).toEqual(at('12:40'));
    expect(leaveAt({ scheduledOut: null, estimatedOut: null })).toBeNull();
  });
});

describe('the leave alert', () => {
  it('is due from the time to leave until 15 minutes after', () => {
    const clocks = ['12:34', '12:35', '12:50', '12:51'];
    expect(dueAt(clocks)).toEqual([false, true, true, false]);
    // A delay changes nothing, and with no schedule it goes by the estimate.
    expect(dueAt(clocks, { estimatedOut: at('16:00') })).toEqual([false, true, true, false]);
    const unscheduled = { scheduledOut: null, estimatedOut: at('14:35') };
    expect(dueAt(clocks, unscheduled)).toEqual([false, true, true, false]);
    expect(dueAt(clocks, { scheduledOut: null })).toEqual([false, false, false, false]);
  });

  it('leaving earlier, is due until 15 minutes after the schedule’s time to leave', () => {
    const early = { estimatedOut: at('13:55') };
    expect(windowOf(early)).toEqual({ leaveAt: at('11:55'), until: at('12:50') });
    expect(dueAt(['11:54', '11:55', '12:11', '12:50', '12:51'], early)).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it('can still go before then, but not once the flight has left or is cancelled', () => {
    expect(stillToLeave('scheduled', windowOf(), at('08:00'))).toBe(true);
    expect(stillToLeave('departed', windowOf(), at('12:35'))).toBe(false);
    expect(stillToLeave('cancelled', windowOf(), at('08:00'))).toBe(false);
  });

  it('says where to, when it departs, and how old the travel time is', () => {
    expect(leaveAlert(view(), PLAN, at('12:35'))).toEqual({
      aps: {
        alert: {
          title: 'Leave now for DCA',
          body: 'YX 5772 departs 9:35 AM · 45 min drive, checked 2 hr ago',
        },
        sound: 'default',
        'thread-id': 'RPA5772-KDCA-2026-11-28',
        'interruption-level': 'time-sensitive',
      },
      flightId: 'RPA5772-KDCA-2026-11-28',
    });
    expect(leaveCollapseId('RPA5772-KDCA-2026-11-28')).toBe('leave-RPA5772-KDCA-2026-11-28');
  });

  it('gives the expected departure, and none when there isn’t one', () => {
    expect(body({}, at('12:35'), { estimatedOut: at('16:05') })).toContain('departs 11:05 AM · ');
    expect(body({}, at('12:35'), { scheduledOut: null })).toMatch(/^YX 5772 · 45 min drive/u);
  });

  it('words the travel time and its age', () => {
    expect(body({ travelMinutes: 95, travelMode: 'transit' })).toContain('1 hr 35 min by transit');
    expect(body({ travelMinutes: 60 })).toContain('· 1 hr drive');
    expect(body({ travelMinutes: 0 })).toContain('· 0 min drive');
    const checked = ['12:36', '12:31', '12:30', '11:36', '11:35'].map(
      (clock) => body({ checkedAt: at(clock) }).split('checked ')[1],
    );
    expect(checked).toEqual(['just now', 'just now', '5 min ago', '59 min ago', '1 hr ago']);
    expect(body({ checkedAt: new Date('2026-11-25T12:35:00Z') })).toContain('checked 3 days ago');
  });
});
