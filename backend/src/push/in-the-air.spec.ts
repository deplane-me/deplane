import { at, s, view } from '../../test/support/push-view.js';
import { contentStateOf, staleDateFor, updatePayload } from './activity.js';
import { inTheAirStaleAt, onItsWay, redrawDue } from './in-the-air.js';

// A Live Activity while its flight is on its way: when it's redrawn, and when
// it goes stale (the redraw itself: test/live-activity-redraw.e2e-spec.ts).

const cruising = view(
  { actualOut: at('14:40'), actualOff: at('14:52') },
  { phase: 'en_route', nextPollAt: at('17:00') },
);
const landed = view({ actualOff: at('14:52'), actualOn: at('15:38') }, { phase: 'landed' });

describe('a Live Activity in the air', () => {
  it('goes stale no later than 15 minutes after the push while the flight is on its way', () => {
    // In cruise the next poll can be hours off: stale 15 minutes after the push instead.
    expect(staleDateFor(cruising, at('17:00'), at('15:00'))).toBe(s('15:15'));
    const update = updatePayload(cruising, contentStateOf(cruising), at('15:00'), at('17:00'));
    expect(update.aps['stale-date']).toBe(s('15:15'));
    // A poll due sooner (running late) still comes first.
    expect(staleDateFor(cruising, at('14:55'), at('15:00'))).toBe(s('15:10'));
    // Polling stopped in the air: still drawn again 15 minutes on.
    expect(staleDateFor(cruising, null, at('15:00'))).toBe(s('15:15'));
    // Off the gate, taxiing: on its way too.
    const taxiing = view({ actualOut: at('14:40') }, { phase: 'departed' });
    expect(inTheAirStaleAt(taxiing, at('14:41'))).toBe(s('14:56'));
    // Before it leaves, and once it's down, the next poll alone.
    expect(inTheAirStaleAt(view(), at('13:00'))).toBeNull();
    expect(staleDateFor(view(), at('16:00'), at('13:00'))).toBe(s('16:15'));
    expect(staleDateFor(landed, at('16:00'), at('15:40'))).toBe(s('16:15'));
    expect(staleDateFor(landed, null, at('15:40'))).toBeNull();
  });

  it('is due a redraw on its way after 10 minutes with nothing sent, and only then', () => {
    expect(onItsWay(cruising)).toBe(true);
    expect(redrawDue(cruising, at('15:00'), at('15:09'))).toBe(false);
    expect(redrawDue(cruising, at('15:00'), at('15:10'))).toBe(true);
    // A real update at 15:08 puts it off again.
    expect(redrawDue(cruising, at('15:08'), at('15:10'))).toBe(false);
    expect(redrawDue(cruising, null, at('15:10'))).toBe(true);
    // Not before it leaves the gate, nor once it's down, at the gate or cancelled.
    expect(redrawDue(view(), null, at('14:00'))).toBe(false);
    expect(onItsWay(landed)).toBe(false);
    expect(redrawDue(landed, at('15:00'), at('16:00'))).toBe(false);
    const cancelled = view({}, { phase: 'cancelled' });
    expect(redrawDue(cancelled, at('12:00'), at('14:00'))).toBe(false);
  });
});
