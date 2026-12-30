import { emptyTimes, type Times } from '../providers/observation.js';
import { flightId, normalizeFlightNumber, parseFlightId, splitIdent } from './flight-id.js';
import { finishedAt, isDownWithoutGate, isFinished, phaseOf, timesToShow } from './phase.js';

const at = (iso: string) => new Date(iso);
const times = (values: Partial<Times>): Times => ({ ...emptyTimes(), ...values });

describe('phaseOf', () => {
  it('follows the out, off, on, in times', () => {
    const base = { cancelled: false, diverted: false };
    expect(phaseOf({ ...base, times: times({}) })).toBe('scheduled');
    expect(phaseOf({ ...base, times: times({ actualOut: at('2026-11-27T10:00Z') }) })).toBe(
      'departed',
    );
    expect(phaseOf({ ...base, times: times({ actualOff: at('2026-11-27T10:10Z') }) })).toBe(
      'en_route',
    );
    expect(phaseOf({ ...base, times: times({ actualOn: at('2026-11-27T12:00Z') }) })).toBe(
      'landed',
    );
    expect(phaseOf({ ...base, times: times({ actualIn: at('2026-11-27T12:08Z') }) })).toBe(
      'arrived',
    );
  });

  it('puts cancelled and diverted first, whatever the times', () => {
    const landed = times({ actualOn: at('2026-11-27T12:00Z') });
    expect(phaseOf({ times: landed, cancelled: true, diverted: false })).toBe('cancelled');
    expect(phaseOf({ times: landed, cancelled: false, diverted: true })).toBe('diverted');
  });

  it('knows when a flight is over', () => {
    const now = at('2026-11-27T12:30Z');
    expect(isFinished('arrived', times({}), now)).toBe(true);
    expect(isFinished('cancelled', times({}), now)).toBe(true);
    expect(isFinished('diverted', times({}), now)).toBe(false);
    expect(isFinished('diverted', times({ actualIn: at('2026-11-27T12:08Z') }), now)).toBe(true);
    expect(isFinished('landed', times({}), now)).toBe(false);
    expect(finishedAt(times({ scheduledIn: at('2026-11-27T12:00Z') }))?.toISOString()).toBe(
      '2026-11-27T12:00:00.000Z',
    );
  });

  it('takes a flight down an hour with no gate time as over, at its wheels-on', () => {
    // FlightAware has no gate feed for some flights (French Bee 720 into Newark): never an actual in.
    const down = times({ actualOn: at('2026-12-03T01:20Z') });
    expect(isDownWithoutGate('landed', down, at('2026-12-03T02:19Z'))).toBe(false);
    expect(isFinished('landed', down, at('2026-12-03T02:19Z'))).toBe(false);
    expect(isDownWithoutGate('landed', down, at('2026-12-03T02:20Z'))).toBe(true);
    expect(isFinished('landed', down, at('2026-12-03T02:20Z'))).toBe(true);
    expect(finishedAt(down)?.toISOString()).toBe('2026-12-03T01:20:00.000Z');
    // The table's hour, as it's set.
    const after30 = { taxiInStopAfter: 30 };
    expect(isFinished('landed', down, at('2026-12-03T01:50Z'), after30)).toBe(true);
    // One diverted too, down wherever it went; never one in the air.
    expect(isDownWithoutGate('diverted', down, at('2026-12-03T02:19Z'))).toBe(false);
    expect(isFinished('diverted', down, at('2026-12-03T02:20Z'))).toBe(true);
    expect(isDownWithoutGate('en_route', down, at('2026-12-03T05:00Z'))).toBe(false);
    expect(isDownWithoutGate('landed', times({}), at('2026-12-03T05:00Z'))).toBe(false);
  });

  it('shows a flight over with no gate time by its runway times, not as expected at the gate', () => {
    const down = times({
      scheduledOn: at('2026-12-09T19:25Z'),
      actualOn: at('2026-12-09T19:00Z'),
      scheduledIn: at('2026-12-09T19:35Z'),
      estimatedIn: at('2026-12-09T19:08Z'),
    });
    expect(timesToShow('landed', down, at('2026-12-09T19:59Z'))).toBe(down);
    expect(timesToShow('landed', down, at('2026-12-09T20:00Z'))).toEqual({
      ...down,
      scheduledIn: null,
      estimatedIn: null,
    });
    // One that got there, and one with no runway schedule to show instead, are as stored.
    const arrived = { ...down, actualIn: at('2026-12-09T19:09Z') };
    expect(timesToShow('arrived', arrived, at('2026-12-09T23:00Z'))).toBe(arrived);
    const unscheduled = { ...down, scheduledOn: null };
    expect(timesToShow('landed', unscheduled, at('2026-12-09T23:00Z'))).toBe(unscheduled);
  });
});

describe('flight ids', () => {
  const key = {
    airlineIcao: 'UAL',
    flightNumber: '60',
    originIcao: 'KSFO',
    localDepartureDate: '2026-11-27',
  };

  it('are the natural key, and read back', () => {
    expect(flightId(key)).toBe('UAL60-KSFO-2026-11-27');
    expect(parseFlightId('UAL60-KSFO-2026-11-27')).toEqual(key);
    expect(parseFlightId('UAL1234A-KSFO-2026-11-27')?.flightNumber).toBe('1234A');
  });

  it('turn away what isn’t one', () => {
    expect(parseFlightId('UA60-2026-11-27')).toBeUndefined();
    expect(parseFlightId('UAL60-KSFO-2026-02-30')).toBeUndefined();
    expect(parseFlightId('ual60-ksfo-2026-11-27')).toBeUndefined();
  });

  it('read numbers as typed, and ICAO idents', () => {
    expect(normalizeFlightNumber(' 0060 ')).toBe('60');
    expect(normalizeFlightNumber('60a')).toBe('60A');
    expect(normalizeFlightNumber('0')).toBe('0');
    expect(normalizeFlightNumber('sixty')).toBeUndefined();
    // Up to five digits: preview flights take any number to 99999.
    expect(normalizeFlightNumber('99999')).toBe('99999');
    expect(normalizeFlightNumber('100000')).toBeUndefined();
    expect(parseFlightId('DAL99999-KLAX-2026-11-27')).toMatchObject({ flightNumber: '99999' });
    expect(splitIdent('ACA6060')).toEqual({ airline: 'ACA', number: '6060' });
    expect(splitIdent('N12345')).toBeUndefined();
  });
});
