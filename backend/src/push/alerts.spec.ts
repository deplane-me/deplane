import { at, DCA, PHL, view } from '../../test/support/push-view.js';
import type { Change } from '../flights/changes.js';
import type { Times } from '../providers/observation.js';
import { alertOf, forFriendNewsOf, newsOf, sharedAlert } from './alerts.js';

const change = (field: string, old: string | null, value: string | null, text: string): Change => ({
  field,
  old,
  new: value,
  text,
});

const levelOf = (times: Partial<Times>, changes: Change[]) =>
  alertOf(view(times), changes)?.aps['interruption-level'];

describe('alerts', () => {
  it('tells an ingest’s news in one alert: title, sentences, the flight to open', () => {
    const alert = alertOf(view(), [
      change('departure.gate', 'B15', 'B17', 'Gate changed from B15 to B17'),
      change(
        'departure.estimatedOut',
        null,
        at('14:42').toISOString(),
        'Departure now expected at 9:42 AM',
      ),
    ]);
    expect(alert).toEqual({
      aps: {
        alert: {
          title: 'YX 5772 · DCA to LGA',
          body: 'Gate changed from B15 to B17. Departure now expected at 9:42 AM',
        },
        sound: 'default',
        'thread-id': 'RPA5772-KDCA-2026-11-28',
        'interruption-level': 'time-sensitive',
      },
      flightId: 'RPA5772-KDCA-2026-11-28',
    });
  });

  it('uses ICAO codes where there’s no IATA one, and the booked destination', () => {
    const alert = alertOf(
      view({}, { airlineIata: null, origin: { ...DCA, iata: null }, divertedTo: PHL }),
      [change('divertedTo', null, 'KPHL', 'Diverted to Philadelphia (PHL)')],
    );
    expect(alert?.aps.alert.title).toBe('RPA 5772 · KDCA to LGA');
  });

  it('isn’t news: the aircraft, or no change at all', () => {
    expect(
      alertOf(view(), [
        change('aircraft.registration', null, 'N123RP', 'Aircraft N123RP assigned'),
        change('aircraft.typeCode', 'E170', 'E175', 'Aircraft changed to a Embraer 175'),
      ]),
    ).toBeUndefined();
    expect(alertOf(view(), [])).toBeUndefined();
  });

  it('tells runway estimates only for a flight with no gate times', () => {
    const takeoff = change(
      'departure.estimatedOff',
      null,
      at('15:00').toISOString(),
      'Takeoff now expected at 10:00 AM',
    );
    const landing = change(
      'arrival.estimatedOn',
      null,
      at('15:45').toISOString(),
      'Landing now expected at 10:45 AM',
    );
    expect(newsOf([takeoff, landing], view().times)).toEqual([]);
    const runwayOnly = view({ scheduledOut: null, scheduledIn: null }).times;
    expect(newsOf([takeoff, landing], runwayOnly)).toEqual([takeoff, landing]);
  });

  it('never tells a scheduled runway time moving, gate times or not', () => {
    const takeoff = change(
      'departure.scheduledOff',
      at('14:55').toISOString(),
      at('14:58').toISOString(),
      'Scheduled takeoff moved to 9:58 AM',
    );
    const landing = change(
      'arrival.scheduledOn',
      at('15:40').toISOString(),
      at('15:43').toISOString(),
      'Scheduled landing moved to 10:43 AM',
    );
    expect(newsOf([takeoff, landing], view().times)).toEqual([]);
    const runwayOnly = view({ scheduledOut: null, scheduledIn: null }).times;
    expect(newsOf([takeoff, landing], runwayOnly)).toEqual([]);
  });

  it('isn’t news: a gate, terminal or belt the provider stopped giving', () => {
    const left = change(
      'departure.actualOut',
      null,
      at('14:57').toISOString(),
      'Left the gate at 9:57 AM',
    );
    const gone = [
      change('arrival.terminal', 'C', null, 'Arrival terminal C removed'),
      change('arrival.gate', '92', null, 'Arrival gate 92 removed'),
      change('departure.gate', 'B15', null, 'Departure gate B15 removed'),
      change('arrival.baggage', '4', null, 'Baggage belt 4 removed'),
    ];
    expect(alertOf(view(), gone)).toBeUndefined();
    expect(alertOf(view(), [...gone, left])?.aps.alert.body).toBe('Left the gate at 9:57 AM');
  });

  it('is news: phases, gate events, gates, terminals, belts and time moves', () => {
    const news = [
      change('phase', 'SCHEDULED', 'CANCELLED', 'Cancelled'),
      change('departure.actualOut', null, at('14:40').toISOString(), 'Left the gate at 9:40 AM'),
      change('departure.actualOff', null, at('14:52').toISOString(), 'Took off at 9:52 AM'),
      change('arrival.actualOn', null, at('15:38').toISOString(), 'Landed at 10:38 AM'),
      change(
        'arrival.actualIn',
        null,
        at('15:45').toISOString(),
        'Arrived at the gate at 10:45 AM',
      ),
      change('arrival.gate', '92', '94', 'Arrival gate changed from 92 to 94'),
      change('departure.terminal', null, '2', 'Departure terminal 2'),
      change('arrival.baggage', null, '4', 'Baggage belt 4'),
      change(
        'arrival.estimatedIn',
        null,
        at('16:00').toISOString(),
        'Arrival now expected at 11:00 AM',
      ),
    ];
    expect(newsOf(news, view().times)).toEqual(news);
  });

  it('is time-sensitive for a cancellation, a diversion or a gate change before departure', () => {
    const gate = change('departure.gate', 'B15', 'B17', 'Gate changed from B15 to B17');
    expect(levelOf({}, [gate])).toBe('time-sensitive');
    expect(levelOf({ actualOut: at('14:40') }, [gate])).toBe('active');
    expect(levelOf({}, [change('departure.gate', null, 'B15', 'Departure gate B15')])).toBe(
      'active',
    );
    expect(levelOf({}, [change('phase', 'SCHEDULED', 'DIVERTED', 'Diverted')])).toBe(
      'time-sensitive',
    );
    expect(levelOf({}, [change('arrival.baggage', null, '4', 'Baggage belt 4')])).toBe('active');
  });

  it('tells a flight tracked for a friend only taking off, landing, the end of it and a big delay', () => {
    const times = view().times;
    const gate = change('departure.gate', 'B15', 'B17', 'Gate changed from B15 to B17');
    const tookOff = change('departure.actualOff', null, at('14:52').toISOString(), 'Took off');
    const landed = change('arrival.actualOn', null, at('15:38').toISOString(), 'Landed');
    const cancelled = change('phase', 'SCHEDULED', 'CANCELLED', 'Cancelled');
    const late = (from: string, to: string) =>
      change(
        'arrival.estimatedIn',
        at(from).toISOString(),
        at(to).toISOString(),
        'Arrival now expected',
      );
    const first = change('arrival.estimatedIn', null, at('16:00').toISOString(), 'Expected');
    expect(forFriendNewsOf([gate, tookOff, landed, cancelled], times)).toEqual([
      tookOff,
      landed,
      cancelled,
    ]);
    // Scheduled in at 15:50: 10 minutes late isn't news, 30 is; 40 then 45 isn't again, 40 then 80 is.
    expect(forFriendNewsOf([first], times)).toEqual([]);
    expect(forFriendNewsOf([late('16:00', '16:20')], times)).toHaveLength(1);
    expect(forFriendNewsOf([late('16:30', '16:40')], times)).toEqual([]);
    expect(forFriendNewsOf([late('16:30', '17:10')], times)).toHaveLength(1);
  });

  it('tells someone a flight was shared with them, and where to find it', () => {
    expect(
      sharedAlert({ id: 'u1', name: 'Dale' }, 'UA 60', 'SFO to MEL', 'UAL60-KSFO-2026-11-27').aps
        .alert,
    ).toEqual({
      title: 'Dale shared UA 60 with you',
      body: 'SFO to MEL. It’s in your Friends tab.',
    });
  });
});
