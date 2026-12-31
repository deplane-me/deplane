import { at, s, view } from '../../test/support/push-view.js';
import { contentStateOf, updatePayload } from './activity.js';
import { cardMoments, doorsShut } from './card-moments.js';
import { realMoments } from './stale.js';

// view()'s flight leaves at 14:35 and is at the gate 15:50, by Republic: its
// doors shut 20 minutes before it leaves.

const moments = (...of: Parameters<typeof view>) => cardMoments(contentStateOf(view(...of)), 20);
/** A data source an hour ahead of the real clock. */
const hourAhead = (each: Date) => new Date(each.getTime() - 3_600_000);

describe('when a Live Activity’s card changes by itself', () => {
  it('is as boarding starts and the doors shut, before it leaves', () => {
    expect(moments()).toEqual([s('14:00'), s('14:15')]);
    expect(moments({ estimatedOut: at('15:00') })).toEqual([s('14:25'), s('14:40')]);
    expect(moments({ scheduledOut: null, scheduledOff: null })).toEqual([]);
  });

  it('boards a long flight sooner, and always 15 minutes or more before the doors', () => {
    expect(moments({ scheduledIn: at('20:35') })).toEqual([s('13:45'), s('14:15')]);
    expect(cardMoments(contentStateOf(view()), 30)).toEqual([s('13:50'), s('14:05')]);
  });

  it('knows when some airlines shut the doors', () => {
    const airlines = ['UAL', 'AAL', 'SWA', 'RYR', 'DAL'];
    expect(airlines.map((icao) => doorsShut(icao))).toEqual([15, 15, 10, 30, 20]);
  });

  it('is 10 minutes after a new gate too', () => {
    const gateMoved = { was: 'B12', at: at('13:40') };
    expect(moments({}, { gateMoved })).toEqual([s('13:50'), s('14:00'), s('14:15')]);
  });

  it('is takeoff once off the gate, landing in the air, and nothing after or when cancelled', () => {
    const out = { actualOut: at('14:40') };
    const off = { ...out, actualOff: at('14:52') };
    expect(moments(out, { phase: 'departed' })).toEqual([s('14:50')]);
    expect(moments(off, { phase: 'en_route' })).toEqual([s('15:40')]);
    expect(moments({ ...off, actualOn: at('15:38') }, { phase: 'landed' })).toEqual([]);
    expect(moments({}, { phase: 'cancelled' })).toEqual([]);
  });

  it('makes a push go stale at the next of them, if that’s sooner', () => {
    const flight = view();
    const stale = (now: string, nextPollAt: Date | null) =>
      updatePayload(flight, contentStateOf(flight), at(now), nextPollAt).aps['stale-date'];
    expect(stale('13:30', at('14:20'))).toBe(s('14:00'));
    expect(stale('14:00', at('14:20'))).toBe(s('14:15'));
    expect(stale('14:00', null)).toBe(s('14:15'));
    expect(stale('14:15', at('14:20'))).toBe(s('14:35'));
    expect(stale('13:30', at('13:35'))).toBe(s('13:50'));
  });

  it('is on the real clock for a flight in a data source on its own time', () => {
    expect(realMoments(view(), contentStateOf(view()), hourAhead)).toEqual([
      at('13:00'),
      at('13:15'),
    ]);
  });
});
