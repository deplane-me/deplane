import { type Observation, ObservationSchema, toJson } from '../providers/observation.js';
import {
  cutoffOf,
  DEFAULT_DAYS,
  KINDS_WITHOUT_FLIGHT_DATA,
  LICENSE_DAYS,
  RAW_CHANGE_FIELDS,
  reducedObservation,
  zoneAt,
} from './rules.js';

const airport = (icao: string, iata: string) => ({
  icao,
  iata,
  lid: iata,
  timeZone: 'America/Los_Angeles',
  name: `${iata} International`,
  city: 'Somewhere',
});

const observation: Observation = {
  provider: 'aeroapi',
  externalId: 'UAL60-1795000000-airline-0001',
  kind: 'live',
  airlineIcao: 'UAL',
  airlineIata: 'UA',
  flightNumber: '60',
  origin: airport('KSFO', 'SFO'),
  destination: airport('YMML', 'MEL'),
  plannedDestination: null,
  cancelled: false,
  diverted: false,
  times: {
    scheduledOut: new Date('2026-11-28T06:55:00Z'),
    estimatedOut: null,
    actualOut: new Date('2026-11-28T07:01:00Z'),
    scheduledOff: null,
    estimatedOff: null,
    actualOff: new Date('2026-11-28T07:18:00Z'),
    scheduledOn: null,
    estimatedOn: null,
    actualOn: null,
    scheduledIn: new Date('2026-11-29T13:55:00Z'),
    estimatedIn: null,
    actualIn: null,
  },
  departureGate: 'G94',
  departureTerminal: '3',
  arrivalGate: 'B7',
  arrivalTerminal: 'I',
  baggage: '5',
  departureRunway: '1R',
  arrivalRunway: '4L',
  registration: 'N27965',
  aircraftType: 'B789',
  seats: { first: 0, business: 48, economy: 209 },
  inboundExternalId: 'UAL1176-1795000000-airline-0002',
  codeshares: ['ANZ9060'],
  distanceMiles: 7856,
  progressPercent: 40,
  status: 'En Route / On Time',
};

describe('the retention rules', () => {
  it('keeps no more than the licenses’ 30 days, 25 by default', () => {
    expect(LICENSE_DAYS).toBe(30);
    expect(DEFAULT_DAYS).toBeLessThan(LICENSE_DAYS);
    expect(cutoffOf(new Date('2026-12-26T12:00:00Z'), 25)).toEqual(
      new Date('2026-12-01T12:00:00Z'),
    );
  });

  it('reduces an observation to Deplane’s reading of it: the times and flight, not FlightAware’s values', () => {
    const reduced = reducedObservation(toJson(observation));
    // Still an observation in shape.
    const parsed = ObservationSchema.parse(reduced);
    expect(parsed).toEqual({
      ...observation,
      externalId: null,
      origin: { icao: 'KSFO', iata: 'SFO', lid: 'SFO', timeZone: null, name: null, city: null },
      destination: {
        icao: 'YMML',
        iata: 'MEL',
        lid: 'MEL',
        timeZone: null,
        name: null,
        city: null,
      },
      plannedDestination: null,
      departureGate: null,
      departureTerminal: null,
      arrivalGate: null,
      arrivalTerminal: null,
      baggage: null,
      departureRunway: null,
      arrivalRunway: null,
      registration: null,
      aircraftType: null,
      seats: null,
      inboundExternalId: null,
      codeshares: [],
      status: null,
    });
    // And reducing it again changes nothing.
    expect(reducedObservation(reduced)).toEqual(reduced);
  });

  it('leaves something that isn’t an observation as it is', () => {
    expect(reducedObservation(null)).toBeNull();
    expect(reducedObservation('text')).toBe('text');
  });

  it('clears the changes that told FlightAware’s values, not the times or phase', () => {
    expect(RAW_CHANGE_FIELDS).toContain('departure.gate');
    expect(RAW_CHANGE_FIELDS).toContain('aircraft.registration');
    expect(RAW_CHANGE_FIELDS).not.toContain('phase');
    expect(RAW_CHANGE_FIELDS.some((field) => field.includes('actual'))).toBe(false);
  });

  it('keeps 90 days only the trail’s events that carry no flight data', () => {
    for (const kind of [
      'provider.call',
      'ingest',
      'push.queued',
      'poll.started',
      'client.push_received',
    ]) {
      expect(KINDS_WITHOUT_FLIGHT_DATA).not.toContain(kind);
    }
    expect(KINDS_WITHOUT_FLIGHT_DATA).toContain('pairing.created');
  });

  it('works an airport’s zone out from its coordinates', () => {
    expect(zoneAt(40.64, -73.78)).toBe('America/New_York');
    expect(zoneAt(null, 151.18)).toBeNull();
    expect(zoneAt(200, 0)).toBeNull();
  });
});
