// Made-up AeroAPI v4 records for the adapter's e2e tests, in the shape
// FlightAware's OpenAPI spec gives (4.17.1). None of it is FlightAware's
// data: the ids, times and registrations are invented.

export const UAL60_ID = 'UAL60-1795000000-airline-0001';

const SFO = {
  code: 'KSFO',
  code_icao: 'KSFO',
  code_iata: 'SFO',
  code_lid: 'SFO',
  timezone: 'America/Los_Angeles',
  name: 'San Francisco Int’l',
  city: 'San Francisco',
  airport_info_url: '/airports/KSFO',
};

const MEL = {
  code: 'YMML',
  code_icao: 'YMML',
  code_iata: 'MEL',
  code_lid: null,
  timezone: 'Australia/Melbourne',
  name: 'Melbourne',
  city: 'Melbourne',
  airport_info_url: '/airports/YMML',
};

/** UA 60, San Francisco to Melbourne, the night of 27 Nov 2026, before it leaves. */
const UAL60: Record<string, unknown> = {
  ident: 'UAL60',
  ident_icao: 'UAL60',
  ident_iata: 'UA60',
  fa_flight_id: UAL60_ID,
  operator: 'UAL',
  operator_icao: 'UAL',
  operator_iata: 'UA',
  flight_number: '60',
  registration: 'N27965',
  atc_ident: null,
  inbound_fa_flight_id: 'UAL1176-1795000000-airline-0002',
  codeshares: ['ANZ9060'],
  codeshares_iata: ['NZ9060'],
  blocked: false,
  diverted: false,
  cancelled: false,
  position_only: false,
  origin: SFO,
  destination: MEL,
  departure_delay: 0,
  arrival_delay: 0,
  filed_ete: 54_000,
  progress_percent: 0,
  status: 'Scheduled',
  aircraft_type: 'B789',
  route_distance: 7856,
  filed_airspeed: 488,
  filed_altitude: 390,
  route: null,
  baggage_claim: null,
  seats_cabin_business: 48,
  seats_cabin_coach: 209,
  seats_cabin_first: 0,
  gate_origin: 'G98',
  gate_destination: null,
  terminal_origin: 'I',
  terminal_destination: '2',
  type: 'Airline',
  scheduled_out: '2026-11-28T06:55:00Z',
  estimated_out: '2026-11-28T06:55:00Z',
  actual_out: null,
  scheduled_off: '2026-11-28T07:10:00Z',
  estimated_off: '2026-11-28T07:10:00Z',
  actual_off: null,
  scheduled_on: '2026-11-28T22:27:00Z',
  estimated_on: '2026-11-28T22:27:00Z',
  actual_on: null,
  scheduled_in: '2026-11-28T22:35:00Z',
  estimated_in: '2026-11-28T22:35:00Z',
  actual_in: null,
  foresight_predictions_available: false,
};

/** A flight record: UA 60, with what a test changes. */
export const aeroFlight = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...UAL60,
  ...overrides,
});

/** /flights/{ident}'s answer. */
export const flights = (...records: Record<string, unknown>[]) => ({
  body: { flights: records, num_pages: 1, links: null },
});

/** A /schedules entry: UA 1175, San Francisco to Los Angeles, with what a test changes. */
export const aeroScheduled = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  ident: 'UAL1175',
  ident_icao: 'UAL1175',
  ident_iata: 'UA1175',
  actual_ident: null,
  actual_ident_icao: null,
  actual_ident_iata: null,
  aircraft_type: 'B789',
  scheduled_in: '2026-11-28T00:55:00Z',
  scheduled_out: '2026-11-27T22:30:00Z',
  origin: 'KSFO',
  origin_icao: 'KSFO',
  origin_iata: 'SFO',
  origin_lid: 'SFO',
  destination: 'KLAX',
  destination_icao: 'KLAX',
  destination_iata: 'LAX',
  destination_lid: 'LAX',
  fa_flight_id: null,
  meal_service: '',
  seats_cabin_business: 0,
  seats_cabin_coach: 150,
  seats_cabin_first: 16,
  ...overrides,
});

/** DL 671, New York to Los Angeles, landed, sold as AF 2390 and KL 6037. */
export const DAL671 = aeroFlight({
  ident: 'DAL671',
  ident_icao: 'DAL671',
  ident_iata: 'DL671',
  fa_flight_id: 'DAL671-1795000000-airline-0003',
  operator_icao: 'DAL',
  operator_iata: 'DL',
  flight_number: '671',
  codeshares: ['AFR2390', 'KLM6037'],
  origin: { code: 'KJFK', code_icao: 'KJFK', code_iata: 'JFK', timezone: 'America/New_York' },
  destination: {
    code: 'KLAX',
    code_icao: 'KLAX',
    code_iata: 'LAX',
    timezone: 'America/Los_Angeles',
  },
  scheduled_out: '2026-11-27T13:00:00Z',
  actual_out: '2026-11-27T13:04:00Z',
  actual_off: '2026-11-27T13:20:00Z',
  actual_on: '2026-11-27T19:02:00Z',
  actual_in: '2026-11-27T19:10:00Z',
  status: 'Arrived / Gate Arrival',
});

export const SFO_DELAYS = {
  airport: 'KSFO',
  category: 'weather',
  color: 'yellow',
  delay_secs: 1800,
  reasons: [
    {
      category: 'weather',
      color: 'yellow',
      delay_secs: 1800,
      reason: 'Arrivals delayed 30 minutes, low ceilings',
    },
  ],
};
