import { at, view } from '../../test/support/push-view.js';
import { checkinAlert, inCheckinWindow, scheduledDepartureOf } from './checkin.js';

// YX 5772 is booked out of the gate at 14:35 UTC on the 28th (9:35 AM in Washington).
const dayBefore = (clock: string) => new Date(`2026-11-27T${clock}:00Z`);

describe('check-in reminders', () => {
  it('are due from 5 minutes before check-in opens, a day before departure, until 3 hours before', () => {
    expect(inCheckinWindow(view(), dayBefore('14:29'))).toBe(false);
    expect(inCheckinWindow(view(), dayBefore('14:30'))).toBe(true);
    expect(inCheckinWindow(view(), at('11:34'))).toBe(true);
    expect(inCheckinWindow(view(), at('11:35'))).toBe(false);
  });

  it('go by the schedule, not a delay: the airline opens check-in by it', () => {
    const late = view({ estimatedOut: at('20:00') });
    expect(inCheckinWindow(late, dayBefore('14:30'))).toBe(true);
    expect(inCheckinWindow(late, at('12:00'))).toBe(false);
  });

  it('use the runway schedule when there’s no gate one, and none without either', () => {
    const runway = view({ scheduledOut: null });
    expect(scheduledDepartureOf(runway.times)).toEqual(at('14:50'));
    expect(inCheckinWindow(runway, dayBefore('14:45'))).toBe(true);
    expect(inCheckinWindow(view({ scheduledOut: null, scheduledOff: null }), at('00:00'))).toBe(
      false,
    );
  });

  it('aren’t due for a flight cancelled or on its way', () => {
    expect(inCheckinWindow(view({}, { phase: 'cancelled' }), at('00:00'))).toBe(false);
    expect(inCheckinWindow(view({}, { phase: 'departed' }), at('00:00'))).toBe(false);
  });

  it('say check-in opens soon, then when it leaves, in the origin’s time', () => {
    expect(checkinAlert(view(), dayBefore('14:30'))).toEqual({
      aps: {
        alert: {
          title: 'YX 5772 · DCA to LGA',
          body: 'Check-in opens in 5 minutes. Departs 9:35 AM, in 24 hours.',
        },
        sound: 'default',
        'thread-id': 'RPA5772-KDCA-2026-11-28',
        'interruption-level': 'active',
      },
      flightId: 'RPA5772-KDCA-2026-11-28',
    });
    expect(checkinAlert(view(), new Date('2026-11-27T14:34:30Z')).aps.alert.body).toBe(
      'Check-in opens in 1 minute. Departs 9:35 AM, in 24 hours.',
    );
  });

  it('say it’s open for a flight saved later, with the expected time once there is one', () => {
    const alert = checkinAlert(view({ estimatedOut: at('16:05') }), at('03:00'));
    expect(alert.aps.alert.body).toBe('Check-in is open. Departs 11:05 AM, in 13 hours.');
  });
});
