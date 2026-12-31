import { at, s, view } from '../../test/support/push-view.js';
import { contentStateOf, startPayload, updatePayload } from './activity.js';
import { plannedNow, staleDateOf } from './stale.js';

describe('when a Live Activity’s push goes stale', () => {
  it('goes stale 15 minutes after the next poll, or never once polling stops', () => {
    expect(staleDateOf(at('15:00'))).toBe(s('15:15'));
    expect(staleDateOf(null)).toBeNull();
    // At the gate and looked at for the belt: no next poll, so no stale date.
    const done = view({ actualIn: at('15:45') }, { phase: 'arrived' });
    expect(plannedNow(done, at('16:30'))).toBeNull();
    expect(updatePayload(done, contentStateOf(done), at('16:30'), null).aps).not.toHaveProperty(
      'stale-date',
    );
  });

  it('goes stale from the next poll it’s given, not one worked out from when it’s sent', () => {
    // Between polls (a token reported at 14:12): the poll stored for 14:20 is the next.
    // Leaving late, so no change to its card comes first (card-moments.spec.ts).
    const between = view({ estimatedOut: at('16:00') }, { nextPollAt: at('14:20') });
    const update = updatePayload(between, contentStateOf(between), at('14:12'), at('14:20'));
    expect(update.aps['stale-date']).toBe(s('14:35'));
    const start = startPayload(between, contentStateOf(between), at('14:12'), at('14:20'));
    expect(start.aps['stale-date']).toBe(s('14:35'));
  });
});
