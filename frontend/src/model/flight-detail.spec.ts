import {
  aboutLine,
  type FlightDetailLike,
  headerStatus,
  landsAt,
  mapPoints,
  milesLine,
} from './flight-detail.ts';
import { arrivalEnd, departureEnd } from './flight-ends.ts';
import { historyLines, pollCount } from './flight-history.ts';

/** 2026-11-30T02:00:00Z: UA 2012 is over Nebraska. */
const now = new Date('2026-11-30T02:00:00Z');

const EWR = {
  icao: 'KEWR',
  iata: 'EWR',
  name: 'Newark Liberty',
  coordinates: { latitude: 40.69, longitude: -74.17 },
};
const SFO = {
  icao: 'KSFO',
  iata: 'SFO',
  name: 'San Francisco',
  coordinates: { latitude: 37.62, longitude: -122.38 },
};
const OAK = {
  icao: 'KOAK',
  iata: 'OAK',
  name: null,
  city: 'Oakland',
  coordinates: { latitude: 37.72, longitude: -122.22 },
};

function flight(changes: Partial<FlightDetailLike> = {}): FlightDetailLike {
  return {
    id: 'UAL2012-KEWR-2026-11-29',
    number: '2012',
    localDepartureDate: '2026-11-29',
    airline: { iata: 'UA', icao: 'UAL', name: 'United' },
    phase: 'EN_ROUTE',
    progress: 0.64,
    distanceMiles: 2566,
    aircraft: { type: 'Boeing 737 MAX 9', typeCode: 'B39M', registration: 'N37522' },
    origin: EWR,
    destination: SFO,
    divertedTo: null,
    departure: {
      terminal: 'C',
      gate: 'C93',
      gateWas: 'C71',
      scheduledOut: '2026-11-29T22:05:00Z',
      estimatedOut: '2026-11-29T22:30:00Z',
      actualOut: '2026-11-29T22:30:00Z',
      actualOff: '2026-11-29T22:45:00Z',
      timeZone: 'America/New_York',
    },
    arrival: {
      terminal: '3',
      gate: 'F12',
      baggage: '4',
      scheduledIn: '2026-11-30T04:25:00Z',
      estimatedIn: '2026-11-30T04:27:00Z',
      estimatedOn: '2026-11-30T04:19:00Z',
      timeZone: 'America/Los_Angeles',
    },
    position: { latitude: 41, longitude: -100, altitudeFeet: 38_000, groundSpeedMph: 512 },
    ...changes,
  };
}

describe('a flight’s page', () => {
  it('heads it with its status, what flies it and how far along it is', () => {
    expect(headerStatus(flight(), now)).toEqual({
      text: 'IN THE AIR · 2 H 19 MIN LEFT',
      tone: 'air',
    });
    expect(headerStatus(flight({ phase: 'CANCELLED' }), now)).toEqual({
      text: 'CANCELLED',
      tone: 'broken',
    });
    expect(headerStatus(flight({ phase: 'DIVERTED', divertedTo: OAK }), now)).toEqual({
      text: 'DIVERTED TO OAK',
      tone: 'late',
    });
    // Past its landing estimate, still in the air: no time left to say.
    expect(headerStatus(flight(), new Date('2026-11-30T05:00:00Z')).text).toBe('IN THE AIR');
    expect(aboutLine(flight())).toBe(
      'United 2012 · Boeing 737 MAX 9 · N37522 · 38,000 ft · 512 mph',
    );
    expect(
      aboutLine(flight({ airline: { iata: 'UA', icao: 'UAL' }, aircraft: null, position: null })),
    ).toBe('UA 2012');
    expect(milesLine(flight(), 0.64)).toEqual({ flown: '1,642 MI FLOWN', toGo: '924 MI TO GO' });
    expect(milesLine(flight({ distanceMiles: null }), 0.5)).toBeNull();
  });

  it('gives the map its ends and the plane', () => {
    expect(mapPoints(flight(), 0.64)).toEqual({
      from: [-74.17, 40.69],
      to: [-122.38, 37.62],
      plane: [-100, 41],
    });
    expect(mapPoints(flight({ position: null }), 0.64)?.plane).toBe('along');
    expect(mapPoints(flight({ position: null }), 0)?.plane).toBeNull();
    expect(mapPoints(flight({ phase: 'SCHEDULED' }), 0)?.plane).toBeNull();
    const diverted = flight({ phase: 'DIVERTED', divertedTo: OAK });
    expect(landsAt(diverted)).toBe(OAK);
    expect(mapPoints(diverted, 1)?.to).toEqual([-122.22, 37.72]);
  });

  it('has no map when an end’s coordinates aren’t known, rather than a route to 0,0', () => {
    expect(mapPoints(flight({ origin: { ...EWR, coordinates: null } }), 0.64)).toBeNull();
    expect(mapPoints(flight({ destination: { ...SFO, coordinates: null } }), 0.64)).toBeNull();
    const diverted = flight({ phase: 'DIVERTED', divertedTo: { ...OAK, coordinates: null } });
    expect(mapPoints(diverted, 1)).toBeNull();
  });

  it('shows each end’s times in its own zone, with its gate, belt and lateness', () => {
    expect(departureEnd(flight())).toEqual({
      label: 'DEPARTED',
      day: 'Sun 29 Nov',
      place: 'Newark Liberty · Terminal C',
      code: 'EWR',
      times: [
        { label: 'Scheduled', value: '5:05 PM', tone: 'neutral' },
        { label: 'Estimated', value: '5:30 PM', tone: 'late' },
        { label: 'Left gate', value: '5:30 PM', tone: 'text' },
      ],
      chips: ['Gate C93', 'Gate was C71', 'Wheels up 5:45 PM', '+25 min'],
    });
    expect(arrivalEnd(flight())).toEqual({
      label: 'ARRIVES',
      day: 'Sun 29 Nov',
      place: 'San Francisco · Terminal 3',
      code: 'SFO',
      times: [
        { label: 'Scheduled', value: '8:25 PM', tone: 'neutral' },
        { label: 'Estimated', value: '8:27 PM', tone: 'ok' },
        { label: 'At gate', value: '—', tone: 'text' },
      ],
      chips: ['Gate F12', 'Belt 4', '+2 min'],
    });
  });

  it('falls back to runway times, says where a diverted flight went, and leaves out what isn’t known', () => {
    const runway = flight({
      phase: 'DIVERTED',
      divertedTo: OAK,
      departure: { scheduledOff: '2026-11-29T22:20:00Z', timeZone: 'America/New_York' },
      arrival: {
        scheduledOn: '2026-11-30T04:17:00Z',
        actualOn: '2026-11-30T04:10:00Z',
        timeZone: 'America/Los_Angeles',
      },
    });
    expect(departureEnd(runway)).toMatchObject({
      label: 'DEPARTS',
      place: 'Newark Liberty',
      times: [
        { label: 'Scheduled', value: '5:20 PM', tone: 'neutral' },
        { label: 'Estimated', value: '—', tone: 'neutral' },
        { label: 'Runway', value: '—', tone: 'text' },
      ],
      chips: [],
    });
    expect(arrivalEnd(runway)).toMatchObject({
      label: 'DIVERTED TO',
      place: 'Oakland',
      code: 'OAK',
      chips: ['-7 min'],
    });
    const nothing = departureEnd(flight({ departure: { timeZone: 'America/New_York' } }));
    expect(nothing.day).toBe('');
    expect(
      arrivalEnd(
        flight({
          phase: 'ARRIVED',
          arrival: { scheduledIn: '2026-11-30T04:25:00Z', actualIn: '2026-11-30T04:25:00Z' },
        }),
      ).label,
    ).toBe('ARRIVED');
  });

  it('lists what happened, newest first, with what each call cost', () => {
    const lines = historyLines(
      [
        {
          at: '2026-11-29T21:10:00Z',
          field: 'departure.gate',
          text: 'Gate changed from C71 to C93',
        },
        { at: '2026-11-29T21:40:00Z', field: 'phase', text: 'Cancelled' },
        { at: '2026-11-29T21:20:00Z', field: 'departure.estimatedOut', text: 'Delayed to 5:30 PM' },
      ],
      [
        { at: '2026-11-29T21:10:00Z', purpose: 'track', status: 'ok', costUsd: 0.005 },
        { at: '2026-11-29T21:11:00Z', purpose: 'conditions', status: 'ok', costUsd: 0 },
        { at: '2026-11-29T21:30:00Z', purpose: 'track', status: 'error', costUsd: 0.12 },
        { at: '2026-11-29T21:35:00Z', purpose: 'refresh', status: 'pending', costUsd: 0.005 },
        { at: '2026-11-29T21:36:00Z', purpose: 'new', status: 'ok', costUsd: 0.005 },
      ],
    );
    expect(lines.map((line) => [line.text, line.tone, line.cost, line.news])).toEqual([
      ['Cancelled', 'broken', '', true],
      ['Asked the provider (new)', 'neutral', '$0.005', false],
      ['Refreshed the flight…', 'neutral', '$0.005', false],
      ['Polled the flight: it failed', 'broken', '$0.12', true],
      ['Delayed to 5:30 PM', 'late', '', true],
      ['Looked up airport delays', 'neutral', 'free', false],
      // The change first, then the poll that found it.
      ['Gate changed from C71 to C93', 'air', '', true],
      ['Polled the flight', 'neutral', '$0.005', false],
    ]);
    expect(
      historyLines([{ at: '2026-11-29T21:00:00Z', field: 'phase', text: 'Departed' }], [])[0]?.tone,
    ).toBe('ok');
    expect(
      pollCount([{ purpose: 'track' }, { purpose: 'conditions' }, { purpose: 'refresh' }]),
    ).toBe(2);
  });
});
