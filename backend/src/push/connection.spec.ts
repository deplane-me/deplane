import { at, DCA, PHL, s, view } from '../../test/support/push-view.js';
import { emptyTimes, type Times } from '../providers/observation.js';
import {
  type Connection,
  connectionOf,
  connectionUrgent,
  nextFlightOf,
  sameConnection,
  verdictOf,
} from './connection.js';
import type { PushLeg } from './view.js';

// view()'s flight lands at LaGuardia, at the gate 15:50 as scheduled.
const LGA = {
  icao: 'KLGA',
  iata: 'LGA',
  city: 'New York',
  timeZone: 'America/New_York',
};
const ORD = {
  icao: 'KORD',
  iata: 'ORD',
  city: 'Chicago',
  timeZone: 'America/Chicago',
};

/** A saved flight out of LaGuardia, leaving at `out` (gate, scheduled). */
function leg(out: string, more: Partial<PushLeg> = {}, times: Partial<Times> = {}): PushLeg {
  return {
    airlineIcao: 'UAL',
    airlineIata: 'UA',
    number: '60',
    origin: LGA,
    destination: ORD,
    phase: 'scheduled',
    times: {
      ...emptyTimes(),
      scheduledOut: at(out),
      scheduledOff: at(out),
      ...times,
    },
    depGate: 'G94',
    depTerminal: 'B',
    ...more,
  };
}

const none = (onward: PushLeg[]) => connectionOf(view({}, { onward }));

const UA60: Connection = {
  name: 'UA 60',
  destination: 'ORD',
  gate: 'G94',
  terminal: 'B',
  departs: s('18:00'),
  departsScheduled: s('18:00'),
  verdict: 'SAFE',
};

describe('a Live Activity’s connection', () => {
  it('is the earliest saved flight leaving where it lands, after it and within a day', () => {
    const later = leg('19:00', { number: '61' });
    const first = leg('17:00', { number: '60' });
    expect(nextFlightOf(view({}, { onward: [later, first] }))).toBe(first);
  });

  it('says what the widget shows of it', () => {
    const next = leg('18:00', {}, { estimatedOut: at('18:10') });
    expect(connectionOf(view({}, { onward: [next] }))).toEqual({
      name: 'UA 60',
      destination: 'ORD',
      gate: 'G94',
      terminal: 'B',
      departs: s('18:10'),
      departsScheduled: s('18:00'),
      verdict: 'SAFE',
    });
  });

  it('names an airline with no IATA code by its ICAO, an airport too', () => {
    const next = leg('18:00', {
      airlineIata: null,
      destination: { ...ORD, iata: null },
      depGate: null,
      depTerminal: null,
    });
    expect(connectionOf(view({}, { onward: [next] }))).toMatchObject({
      name: 'UAL 60',
      destination: 'KORD',
      gate: null,
      terminal: null,
    });
  });

  it('goes by runway times for one with no gate times', () => {
    const next = leg('18:00', {}, { scheduledOut: null, estimatedOff: at('18:20') });
    expect(connectionOf(view({}, { onward: [next] }))).toMatchObject({
      departs: s('18:20'),
      departsScheduled: s('18:00'),
    });
  });

  it('leaves out one leaving before it lands, a day or more after, or from elsewhere', () => {
    expect(none([leg('15:50')])).toBeNull();
    expect(none([leg('15:00')])).toBeNull();
    expect(
      none([leg('18:00', {}, { scheduledOut: new Date(at('15:50').getTime() + 86_400_000) })]),
    ).toBeNull();
    expect(
      connectionOf(
        view(
          {},
          {
            onward: [
              leg('18:00', {}, { scheduledOut: new Date(at('15:49').getTime() + 86_400_000) }),
            ],
          },
        ),
      ),
    ).not.toBeNull();
    expect(none([leg('18:00', { origin: DCA })])).toBeNull();
    expect(none([leg('18:00', {}, { scheduledOut: null, scheduledOff: null })])).toBeNull();
  });

  it('skips a cancelled one, and a cancelled flight connects with nothing', () => {
    const cancelled = leg('17:00', { number: '1', phase: 'cancelled' });
    const flying = leg('18:00', { number: '2' });
    expect(connectionOf(view({}, { onward: [cancelled, flying] }))?.name).toBe('UA 2');
    expect(connectionOf(view({}, { phase: 'cancelled', onward: [flying] }))).toBeNull();
  });

  it('goes from where it lands now: the diversion airport, when diverted', () => {
    const fromPhl = leg('18:30', { origin: PHL, number: '70' });
    expect(connectionOf(view({}, { onward: [leg('18:00'), fromPhl] }))?.name).toBe('UA 60');
    expect(connectionOf(view({}, { divertedTo: PHL, onward: [leg('18:00'), fromPhl] }))).toEqual(
      expect.objectContaining({ name: 'UA 70', departsScheduled: s('18:30') }),
    );
    expect(connectionOf(view({}, { divertedTo: PHL, onward: [leg('18:00')] }))).toBeNull();
  });

  it('times it from the best arrival: a late one turns tight, then at risk', () => {
    const onward = [leg('17:00')];
    const verdict = (estimatedIn: string) =>
      connectionOf(view({ estimatedIn: at(estimatedIn) }, { onward }))?.verdict;
    expect(verdict('16:15')).toBe('SAFE');
    expect(verdict('16:16')).toBe('TIGHT');
    expect(verdict('16:45')).toBe('TIGHT');
    expect(verdict('16:46')).toBe('AT_RISK');
    expect(connectionOf(view({ actualIn: at('17:01') }, { onward }))).toBeNull();
    expect(connectionOf(view({ scheduledIn: null, scheduledOn: null }, { onward }))).toBeNull();
  });

  it('is a stop, whatever the time, when it is the same flight going on', () => {
    // view()'s flight is YX 5772 (RPA).
    const goingOn = leg('16:00', {
      airlineIcao: 'RPA',
      airlineIata: 'YX',
      number: '5772',
    });
    expect(connectionOf(view({}, { onward: [goingOn] }))).toMatchObject({
      name: 'YX 5772',
      verdict: 'STOP',
    });
    const otherAirline = leg('16:00', { airlineIcao: 'UAL', number: '5772' });
    expect(connectionOf(view({}, { onward: [otherAirline] }))?.verdict).toBe('AT_RISK');
  });

  it('is safe with 45 minutes to spare, tight with 15, at risk below', () => {
    expect(verdictOf(144)).toBe('SAFE');
    expect(verdictOf(45)).toBe('SAFE');
    expect(verdictOf(44)).toBe('TIGHT');
    expect(verdictOf(15)).toBe('TIGHT');
    expect(verdictOf(14)).toBe('AT_RISK');
    expect(verdictOf(0)).toBe('AT_RISK');
  });

  it('counts the same connection as the same, and none as none', () => {
    expect(sameConnection(UA60, { ...UA60 })).toBe(true);
    expect(sameConnection(null, null)).toBe(true);
    expect(sameConnection(UA60, null)).toBe(false);
    expect(sameConnection(UA60, { ...UA60, gate: 'G95' })).toBe(false);
  });

  it('is urgent coming or going, for a new flight, gate, verdict or a 5-minute move', () => {
    expect(connectionUrgent(null, null)).toBe(false);
    expect(connectionUrgent(null, UA60)).toBe(true);
    expect(connectionUrgent(UA60, null)).toBe(true);
    expect(connectionUrgent(UA60, { ...UA60 })).toBe(false);
    expect(connectionUrgent(UA60, { ...UA60, name: 'UA 61' })).toBe(true);
    expect(connectionUrgent(UA60, { ...UA60, gate: 'G95' })).toBe(true);
    expect(connectionUrgent(UA60, { ...UA60, verdict: 'TIGHT' })).toBe(true);
    expect(connectionUrgent(UA60, { ...UA60, departs: UA60.departs + 299 })).toBe(false);
    expect(connectionUrgent(UA60, { ...UA60, departs: UA60.departs + 300 })).toBe(true);
  });
});
