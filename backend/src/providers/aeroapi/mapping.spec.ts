import { fromFlight, fromTimetable, withPlannedDestinations } from './mapping.js';
import { type AeroFlight, type AeroScheduled, FlightSchema, ScheduledSchema } from './schemas.js';

// Made-up records in AeroAPI's shape: only the fields the schemas read.
const flight = (overrides: Record<string, unknown> = {}): AeroFlight =>
  FlightSchema.parse({
    ident: 'UAL60',
    ident_icao: 'UAL60',
    fa_flight_id: 'UAL60-1-airline-0001',
    operator_icao: 'UAL',
    operator_iata: 'UA',
    flight_number: '60',
    origin: { code: 'KSFO', code_icao: 'KSFO', code_iata: 'SFO', timezone: 'America/Los_Angeles' },
    destination: { code: 'YMML', code_icao: 'YMML', code_iata: 'MEL' },
    type: 'Airline',
    scheduled_out: '2026-11-28T06:55:00Z',
    ...overrides,
  });

const entry = (overrides: Record<string, unknown> = {}): AeroScheduled =>
  ScheduledSchema.parse({
    ident: 'DAL671',
    ident_icao: 'DAL671',
    ident_iata: 'DL671',
    origin: 'KJFK',
    origin_icao: 'KJFK',
    destination: 'KLAX',
    destination_icao: 'KLAX',
    scheduled_out: '2026-11-27T13:00:00Z',
    scheduled_in: '2026-11-27T19:15:00Z',
    aircraft_type: 'A321',
    ...overrides,
  });

describe('fromFlight', () => {
  it('reads an airline flight', () => {
    const read = fromFlight(flight());
    expect(read?.observation).toMatchObject({
      externalId: 'UAL60-1-airline-0001',
      airlineIcao: 'UAL',
      flightNumber: '60',
      kind: 'live',
      origin: { icao: 'KSFO', iata: 'SFO', timeZone: 'America/Los_Angeles' },
      cancelled: false,
      codeshares: [],
    });
    expect(read?.observation.times.scheduledOut).toEqual(new Date('2026-11-28T06:55:00Z'));
  });

  it('takes the airline and number from the ident when the fields are missing', () => {
    const read = fromFlight(flight({ operator_icao: null, flight_number: null }));
    expect(read?.observation).toMatchObject({ airlineIcao: 'UAL', flightNumber: '60' });
  });

  it('leaves out general aviation, and a flight with no airline', () => {
    expect(fromFlight(flight({ type: 'General_Aviation' }))).toBeUndefined();
    expect(
      fromFlight(
        flight({ ident: 'N12345', ident_icao: null, operator_icao: null, flight_number: null }),
      ),
    ).toBeUndefined();
  });

  it('takes only an airport-shaped code where there is no ICAO', () => {
    const read = fromFlight(
      flight({
        origin: { code: 'L 33.94 -118.41', code_icao: null },
        destination: { code: 'KOAK', code_icao: null, code_iata: '' },
      }),
    );
    expect(read?.observation.origin.icao).toBeNull();
    expect(read?.observation.destination).toMatchObject({ icao: 'KOAK', iata: null });
  });
});

const liveSeats = (counts: Record<string, unknown>) =>
  fromFlight(flight(counts))?.observation.seats;

describe('a live record’s seat counts', () => {
  it('are read when coach is given, a missing cabin as none', () => {
    expect(liveSeats({ seats_cabin_business: 12, seats_cabin_coach: 64 })).toEqual({
      first: 0,
      business: 12,
      economy: 64,
    });
    expect(
      liveSeats({ seats_cabin_first: 0, seats_cabin_business: 76, seats_cabin_coach: 0 }),
    ).toEqual({ first: 0, business: 76, economy: 0 });
  });

  it('are unknown when coach is left out: one cabin isn’t a layout', () => {
    expect(liveSeats({ seats_cabin_first: 20 })).toBeNull();
    expect(liveSeats({})).toBeNull();
  });
});

describe('withPlannedDestinations', () => {
  it('makes a diverted flight’s two records one, going where it went, planned where it was', () => {
    const original = fromFlight(flight({ diverted: true, scheduled_on: '2026-11-28T22:27:00Z' }));
    const diversion = fromFlight(
      flight({
        diverted: true,
        destination: { code: 'YSSY', code_icao: 'YSSY', code_iata: 'SYD' },
        actual_on: '2026-11-28T21:40:00Z',
      }),
    );
    const other = fromFlight(flight({ fa_flight_id: 'UAL60-2-airline-0002' }));
    const read = withPlannedDestinations(
      [original, diversion, other].filter((item) => item !== undefined),
    );
    expect(read).toHaveLength(2);
    expect(read[0]?.observation).toMatchObject({
      destination: { icao: 'YSSY' },
      plannedDestination: { icao: 'YMML' },
    });
    expect(read[1]?.observation.plannedDestination).toBeNull();
  });
});

describe('fromTimetable', () => {
  it('lists each operated flight once, with its marketing numbers as codeshares', () => {
    const read = fromTimetable([
      entry(),
      entry({
        ident: 'AFR2390',
        ident_icao: 'AFR2390',
        actual_ident_icao: 'DAL671',
        actual_ident_iata: 'DL671',
      }),
      entry({ ident: 'KLM6037', ident_icao: 'KLM6037', actual_ident_icao: 'DAL671' }),
      entry({ ident: 'KLM6037', ident_icao: 'KLM6037', actual_ident_icao: 'DAL671' }),
    ]);
    expect(read).toHaveLength(1);
    expect(read[0]?.observation).toMatchObject({
      airlineIcao: 'DAL',
      airlineIata: 'DL',
      flightNumber: '671',
      kind: 'schedule',
      codeshares: ['AFR2390', 'KLM6037'],
      aircraftType: 'A321',
    });
    expect(read[0]?.observation.times.estimatedOut).toBeNull();
  });

  it('stands a codeshare’s entry alone for the flight it names', () => {
    const read = fromTimetable([
      entry({
        ident: 'AFR2390',
        ident_icao: 'AFR2390',
        ident_iata: 'AF2390',
        actual_ident_icao: 'DAL671',
        actual_ident_iata: 'DL671',
      }),
    ]);
    expect(read[0]?.observation).toMatchObject({
      airlineIcao: 'DAL',
      airlineIata: 'DL',
      codeshares: ['AFR2390'],
    });
  });

  it('reads the cabins’ seat counts, US domestic first as business', () => {
    const read = fromTimetable([
      entry({ seats_cabin_first: 0, seats_cabin_business: 20, seats_cabin_coach: 171 }),
    ]);
    expect(read[0]?.observation.seats).toEqual({ first: 0, business: 20, economy: 171 });
  });

  it('reads all-zero or missing seat counts as unknown', () => {
    const zeros = entry({ seats_cabin_first: 0, seats_cabin_business: 0, seats_cabin_coach: 0 });
    expect(fromTimetable([zeros])[0]?.observation.seats).toBeNull();
    expect(fromTimetable([entry()])[0]?.observation.seats).toBeNull();
  });

  it('skips an entry that isn’t an airline number', () => {
    expect(fromTimetable([entry({ ident: 'N12345', ident_icao: null })])).toEqual([]);
  });
});
