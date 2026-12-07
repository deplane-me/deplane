import { at, DCA, PHL, s, view } from '../../test/support/push-view.js';
import {
  attributesOf,
  contentStateOf,
  endOf,
  endPayload,
  inStartWindow,
  plannedNow,
  priorityOf,
  sameState,
  staleDateOf,
  startBodyOf,
  startPayload,
  stateFrom,
  updatePayload,
} from './activity.js';

describe('Live Activity content state', () => {
  it('has every time in whole seconds, gate times first', () => {
    const state = contentStateOf(
      view(
        { estimatedOut: at('14:42'), actualOut: at('14:43'), actualOff: at('14:55') },
        { phase: 'en_route' },
      ),
    );
    expect(state).toEqual({
      phase: 'EN_ROUTE',
      departs: s('14:43'),
      departsScheduled: s('14:35'),
      arrives: s('15:50'),
      arrivesScheduled: s('15:50'),
      takeoff: s('14:55'),
      landing: s('15:40'),
      departed: true,
      airborne: true,
      landed: false,
      arrived: false,
      originTimeZone: 'America/New_York',
      arrivalTimeZone: 'America/New_York',
      departureGate: 'B15',
      departureTerminal: '2',
      arrivalGate: '92',
      arrivalTerminal: 'C',
      baggage: null,
      divertedTo: null,
      observedAt: s('13:00'),
    });
  });

  it('falls back to runway times for a flight with no gate times', () => {
    const state = contentStateOf(
      view({
        scheduledOut: null,
        scheduledIn: null,
        estimatedOff: at('14:58'),
        actualOff: at('15:01'),
      }),
    );
    expect(state).toMatchObject({
      departs: s('15:01'),
      departsScheduled: s('14:50'),
      arrives: s('15:40'),
      arrivesScheduled: s('15:40'),
      takeoff: s('15:01'),
      landing: s('15:40'),
      departed: true,
      airborne: true,
    });
  });

  it('lands a diverted flight where it went: its code and zone', () => {
    const state = contentStateOf(
      view(
        { actualOut: at('14:40'), actualOff: at('14:52') },
        { phase: 'diverted', divertedTo: { ...PHL, timeZone: 'America/Chicago' } },
      ),
    );
    expect(state).toMatchObject({
      phase: 'DIVERTED',
      divertedTo: 'PHL',
      arrivalTimeZone: 'America/Chicago',
      originTimeZone: 'America/New_York',
    });
  });

  it('says a cancelled flight is, with nothing gone', () => {
    expect(contentStateOf(view({}, { phase: 'cancelled' }))).toMatchObject({
      phase: 'CANCELLED',
      departed: false,
      airborne: false,
      landed: false,
      arrived: false,
    });
  });

  it('counts a state as the same whenever only observedAt moved', () => {
    const before = contentStateOf(view());
    const later = contentStateOf(view({}, { observedAt: at('13:30') }));
    expect(sameState(before, later)).toBe(true);
    expect(sameState(null, later)).toBe(false);
    expect(sameState(before, contentStateOf(view({}, { depGate: 'B17' })))).toBe(false);
  });

  it('reads back what it stored, and nothing else', () => {
    const state = contentStateOf(view());
    expect(stateFrom(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(stateFrom(null)).toBeNull();
    expect(stateFrom({ phase: 'SCHEDULED' })).toBeNull();
  });

  it('is urgent for a phase, gate or belt, or a 5-minute move; quiet otherwise', () => {
    const before = contentStateOf(view());
    const next = (times = {}, more = {}) => priorityOf(before, contentStateOf(view(times, more)));
    expect(priorityOf(null, before)).toBe(10);
    expect(next({}, { phase: 'cancelled' })).toBe(10);
    expect(next({}, { arrGate: '94' })).toBe(10);
    expect(next({}, { baggage: '4' })).toBe(10);
    expect(next({ estimatedIn: at('15:55') })).toBe(10);
    expect(next({ estimatedIn: at('15:53') })).toBe(5);
    expect(next({ estimatedOff: at('14:52') })).toBe(5);
    expect(next({ scheduledOff: null })).toBe(10);
  });

  describe('its connection', () => {
    const LGA = { icao: 'KLGA', iata: 'LGA', city: 'New York', timeZone: 'America/New_York' };
    const ORD = { icao: 'KORD', iata: 'ORD', city: 'Chicago', timeZone: 'America/Chicago' };
    const ua60 = (out = '18:14', gate = 'G94') => ({
      airlineIcao: 'UAL',
      airlineIata: 'UA',
      number: '60',
      origin: LGA,
      destination: ORD,
      phase: 'scheduled' as const,
      times: { ...view().times, scheduledOut: at(out), scheduledOff: null, scheduledIn: null },
      depGate: gate,
      depTerminal: 'B',
    });
    const withNext = (times = {}, next = ua60()) => view(times, { onward: [next] });

    it('carries the next saved flight out of where it lands', () => {
      expect(contentStateOf(withNext()).connection).toEqual({
        name: 'UA 60',
        destination: 'ORD',
        gate: 'G94',
        terminal: 'B',
        departs: s('18:14'),
        departsScheduled: s('18:14'),
        verdict: 'SAFE',
      });
    });

    it('is left out when there is none, and read back when there is', () => {
      expect(contentStateOf(view())).not.toHaveProperty('connection');
      const state = contentStateOf(withNext());
      expect(stateFrom(JSON.parse(JSON.stringify(state)))).toEqual(state);
      expect(stateFrom({ ...contentStateOf(view()), connection: null })).not.toBeNull();
    });

    it('is a change worth sending: its gate, time or verdict', () => {
      const before = contentStateOf(withNext());
      const gate = contentStateOf(withNext({}, ua60('18:14', 'G95')));
      const late = contentStateOf(withNext({ estimatedIn: at('17:40') }));
      const slight = contentStateOf(withNext({}, ua60('18:16')));
      expect(sameState(before, contentStateOf(withNext()))).toBe(true);
      expect(sameState(before, gate)).toBe(false);
      expect(sameState(before, contentStateOf(view()))).toBe(false);
      expect(sameState(contentStateOf(view()), before)).toBe(false);
      expect(late.connection?.verdict).toBe('TIGHT');
      expect(priorityOf(before, gate)).toBe(10);
      expect(priorityOf(before, late)).toBe(10);
      expect(priorityOf(contentStateOf(view()), before)).toBe(10);
      expect(sameState(before, slight)).toBe(false);
      expect(priorityOf(before, slight)).toBe(5);
    });
  });

  it('has the attributes the activity keeps', () => {
    expect(attributesOf(view())).toEqual({
      flightId: 'RPA5772-KDCA-2026-11-28',
      airline: 'YX',
      airlineIcao: 'RPA',
      number: '5772',
      origin: 'DCA',
      destination: 'LGA',
      cities: 'Washington to New York',
    });
    expect(attributesOf(view({}, { origin: { ...DCA, city: null } })).cities).toBe(
      'DCA to New York',
    );
  });
});

describe('when an activity starts and ends', () => {
  it('starts within 3 hours of departure, until 30 minutes past, if it hasn’t gone', () => {
    expect(inStartWindow(view(), at('11:34'))).toBe(false);
    expect(inStartWindow(view(), at('11:35'))).toBe(true);
    expect(inStartWindow(view(), at('15:05'))).toBe(true);
    expect(inStartWindow(view(), at('15:06'))).toBe(false);
    expect(inStartWindow(view({}, { phase: 'departed' }), at('15:40'))).toBe(true);
    expect(inStartWindow(view({}, { phase: 'en_route' }), at('15:40'))).toBe(true);
    expect(inStartWindow(view({}, { phase: 'landed' }), at('14:40'))).toBe(false);
    expect(inStartWindow(view({}, { phase: 'cancelled' }), at('13:00'))).toBe(false);
    const noTimes = view({ scheduledOut: null, scheduledOff: null });
    expect(inStartWindow(noTimes, at('13:00'))).toBe(false);
  });

  it('says when it leaves, and from where', () => {
    expect(startBodyOf(view())).toBe('Departs 9:35 AM from gate B15');
    expect(startBodyOf(view({}, { depGate: null }))).toBe('Departs 9:35 AM');
    const noTimes = view({ scheduledOut: null, scheduledOff: null }, { depGate: null });
    expect(startBodyOf(noTimes)).toBe('Departs soon');
    const underway = view({ estimatedIn: at('15:55') }, { phase: 'en_route' });
    expect(startBodyOf(underway)).toBe('Arrives 10:55 AM');
  });

  it('ends at the gate (or down an hour without one), dismissed an hour on, or cancelled, four hours on', () => {
    expect(endOf(view({ actualIn: at('15:45') }, { phase: 'arrived' }), at('15:50'))).toEqual({
      reason: 'arrived',
      dismissal: at('16:45'),
    });
    expect(endOf(view({}, { phase: 'cancelled' }), at('12:00'))).toEqual({
      reason: 'cancelled',
      dismissal: at('16:00'),
    });
    // Down with no gate time (some flights never get one): over at the hour, gone an hour on.
    const down = view({ actualOn: at('15:38') }, { phase: 'landed' });
    expect(endOf(down, at('16:37'))).toBe(undefined);
    expect(endOf(down, at('16:38'))).toEqual({ reason: 'arrived', dismissal: at('17:38') });
  });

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
    const between = view({}, { nextPollAt: at('14:20') });
    const update = updatePayload(between, contentStateOf(between), at('14:12'), at('14:20'));
    expect(update.aps['stale-date']).toBe(s('14:35'));
    const start = startPayload(between, contentStateOf(between), at('14:12'), at('14:20'));
    expect(start.aps['stale-date']).toBe(s('14:35'));
  });

  it('ends with the final state and when to take it away', () => {
    const state = contentStateOf(view({}, { phase: 'cancelled' }));
    expect(endPayload(state, at('12:00'), at('16:00'))).toEqual({
      aps: {
        timestamp: s('12:00'),
        event: 'end',
        'content-state': state,
        'dismissal-date': s('16:00'),
      },
    });
  });
});

describe('a flight in a data source on its own time', () => {
  // The data source's 14:00 was real 12:00, and it runs at 60×: a data source hour is a real minute.
  const warp = { anchorReal: at('12:00').getTime(), anchorWorld: at('14:00').getTime(), speed: 60 };
  const toReal = (instant: Date) =>
    new Date(warp.anchorReal + (instant.getTime() - warp.anchorWorld) / warp.speed);

  it('carries the data source’s clock in whole seconds; none on the real clock', () => {
    const state = contentStateOf(view(), { ...warp, anchorReal: warp.anchorReal + 999 });
    expect(state.clock).toEqual({ real: s('12:00'), world: s('14:00'), speed: 60 });
    expect(contentStateOf(view())).not.toHaveProperty('clock');
    // Its flight's times stay the data source's.
    expect(state.departs).toBe(s('14:35'));
    expect(stateFrom(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('counts a state as the same, and no more urgent, when only the clock changed', () => {
    const before = contentStateOf(view(), warp);
    const faster = contentStateOf(view(), { ...warp, speed: 120 });
    expect(sameState(before, faster)).toBe(true);
    expect(sameState(contentStateOf(view()), faster)).toBe(true);
    expect(priorityOf(before, faster)).toBe(5);
  });

  it('puts its stale-date and dismissal-date on the real clock, its timestamp as given', () => {
    const between = view({}, { nextPollAt: at('15:00') });
    const state = contentStateOf(between, warp);
    const update = updatePayload(between, state, at('12:01'), at('15:00'), toReal);
    // The data source's 15:15 is a real 12:01:15.
    expect(update.aps.timestamp).toBe(s('12:01'));
    expect(update.aps['stale-date']).toBe(s('12:01') + 15);
    const start = startPayload(between, state, at('12:01'), at('15:00'), toReal);
    expect(start.aps['stale-date']).toBe(s('12:01') + 15);
    const end = endPayload(state, at('12:01'), at('16:00'), toReal);
    expect(end.aps['dismissal-date']).toBe(s('12:02'));
  });
});
