// The mock's airports (catalog.ts has its airlines and timetable). Their
// codes, zones and places are public facts; their gates are made up, but
// JFK's, which are its real ones (jfk-gates.ts).

import { JFK_GATES } from './jfk-gates.js';

export interface Airport {
  icao: string;
  iata: string;
  lid: string | null;
  name: string;
  city: string;
  countryCode: string;
  timeZone: string;
  latitude: number;
  longitude: number;
  /** Where its gates are: terminal → gate letters (one letter for each). */
  terminals: Record<string, string>;
  /**
   * For an airport whose layout the server draws (src/airport-layouts/):
   * terminal → the gates it really has, so a mock flight's gate is on the
   * map. Used instead of a letter and a number.
   */
  gates?: Record<string, readonly string[]>;
}

const airport = (
  icao: string,
  iata: string,
  name: string,
  city: string,
  countryCode: string,
  timeZone: string,
  latitude: number,
  longitude: number,
  terminals: Record<string, string>,
  lid: string | null = countryCode === 'US' ? iata : null,
): Airport => ({
  icao,
  iata,
  lid,
  name,
  city,
  countryCode,
  timeZone,
  latitude,
  longitude,
  terminals,
});

const AIRPORTS: Airport[] = [
  airport(
    'KSFO',
    'SFO',
    'San Francisco Intl',
    'San Francisco',
    'US',
    'America/Los_Angeles',
    37.6189,
    -122.3749,
    { '1': 'B', '2': 'D', '3': 'F', I: 'G' },
  ),
  airport(
    'KLAX',
    'LAX',
    'Los Angeles Intl',
    'Los Angeles',
    'US',
    'America/Los_Angeles',
    33.9425,
    -118.4081,
    { '4': '4', '6': '6', '7': '7', B: '1' },
  ),
  airport(
    'KSEA',
    'SEA',
    'Seattle-Tacoma Intl',
    'Seattle',
    'US',
    'America/Los_Angeles',
    47.4489,
    -122.3094,
    { A: 'A', C: 'C', D: 'D', N: 'N' },
  ),
  airport(
    'KOAK',
    'OAK',
    'Oakland Intl',
    'Oakland',
    'US',
    'America/Los_Angeles',
    37.7213,
    -122.2208,
    { '1': '', '2': '' },
  ),
  airport(
    'KSJC',
    'SJC',
    'San Jose Intl',
    'San Jose',
    'US',
    'America/Los_Angeles',
    37.3626,
    -121.929,
    { A: '', B: '' },
  ),
  // Its gates are JFK's own (JFK_GATES), so the map shows them.
  {
    ...airport(
      'KJFK',
      'JFK',
      'John F Kennedy Intl',
      'New York',
      'US',
      'America/New_York',
      40.6398,
      -73.7789,
      { '1': '', '4': '', '5': '', '8': '' },
    ),
    gates: JFK_GATES,
  },
  airport(
    'KEWR',
    'EWR',
    'Newark Liberty Intl',
    'Newark',
    'US',
    'America/New_York',
    40.6925,
    -74.1687,
    { A: 'A', B: 'B', C: 'C' },
  ),
  airport('KLGA', 'LGA', 'LaGuardia', 'New York', 'US', 'America/New_York', 40.7772, -73.8726, {
    B: 'B',
    C: 'C',
  }),
  airport(
    'KBOS',
    'BOS',
    'Boston Logan Intl',
    'Boston',
    'US',
    'America/New_York',
    42.3643,
    -71.0052,
    { A: 'A', B: 'B', C: 'C', E: 'E' },
  ),
  airport(
    'KATL',
    'ATL',
    'Hartsfield-Jackson Intl',
    'Atlanta',
    'US',
    'America/New_York',
    33.6367,
    -84.4281,
    { S: 'A', N: 'B' },
  ),
  airport('KMCO', 'MCO', 'Orlando Intl', 'Orlando', 'US', 'America/New_York', 28.4294, -81.309, {
    A: '',
    B: '',
    C: '',
  }),
  airport(
    'KORD',
    'ORD',
    "Chicago O'Hare Intl",
    'Chicago',
    'US',
    'America/Chicago',
    41.9786,
    -87.9048,
    { '1': 'B', '2': 'E', '3': 'H', '5': 'M' },
  ),
  airport(
    'KDFW',
    'DFW',
    'Dallas-Fort Worth Intl',
    'Dallas-Fort Worth',
    'US',
    'America/Chicago',
    32.8968,
    -97.038,
    { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' },
  ),
  airport(
    'KDAL',
    'DAL',
    'Dallas Love Field',
    'Dallas',
    'US',
    'America/Chicago',
    32.8471,
    -96.8518,
    { '1': '' },
  ),
  airport('KHOU', 'HOU', 'William P Hobby', 'Houston', 'US', 'America/Chicago', 29.6454, -95.2789, {
    '1': '',
  }),
  airport('KDEN', 'DEN', 'Denver Intl', 'Denver', 'US', 'America/Denver', 39.8617, -104.6731, {
    A: 'A',
    B: 'B',
    C: 'C',
  }),
  airport('EGLL', 'LHR', 'London Heathrow', 'London', 'GB', 'Europe/London', 51.4706, -0.4619, {
    '2': 'B',
    '3': '',
    '5': 'A',
  }),
  airport('EDDF', 'FRA', 'Frankfurt Intl', 'Frankfurt', 'DE', 'Europe/Berlin', 50.0333, 8.5706, {
    '1': 'Z',
    '2': 'D',
  }),
  airport('LFPG', 'CDG', 'Charles de Gaulle', 'Paris', 'FR', 'Europe/Paris', 49.0128, 2.55, {
    '2E': 'K',
    '2F': 'F',
  }),
  airport(
    'YSSY',
    'SYD',
    'Sydney Kingsford Smith',
    'Sydney',
    'AU',
    'Australia/Sydney',
    -33.9461,
    151.1772,
    { '1': '', '3': '' },
  ),
  airport(
    'YMML',
    'MEL',
    'Melbourne',
    'Melbourne',
    'AU',
    'Australia/Melbourne',
    -37.6733,
    144.8433,
    { '2': '', '4': '' },
  ),
  airport(
    'NZAA',
    'AKL',
    'Auckland Intl',
    'Auckland',
    'NZ',
    'Pacific/Auckland',
    -37.0081,
    174.7917,
    { I: '', D: '' },
  ),
];

const byCode = new Map<string, Airport>(
  AIRPORTS.flatMap((item): [string, Airport][] => [
    [item.icao, item],
    [item.iata, item],
  ]),
);

/** An airport by its ICAO or IATA code. */
export const airportOf = (code: string): Airport | undefined => byCode.get(code.toUpperCase());

/** An airport the catalogue must have (its own timetable names it). */
export function knownAirport(code: string): Airport {
  const found = airportOf(code);
  if (found === undefined) {
    throw new Error(`No airport ${code} in the catalogue`);
  }
  return found;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in statute miles. */
export function milesBetween(a: Airport, b: Airport): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

/** The nearest other airport to one, for a diversion. */
export function alternateFor(destination: Airport, origin: Airport): Airport {
  const others = AIRPORTS.filter(
    (item) => item.icao !== destination.icao && item.icao !== origin.icao,
  );
  const [nearest] = others.toSorted(
    (a, b) => milesBetween(destination, a) - milesBetween(destination, b),
  );
  if (nearest === undefined) {
    throw new Error('No alternate in the catalogue');
  }
  return nearest;
}
