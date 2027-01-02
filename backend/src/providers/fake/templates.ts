// The fake provider's flights (catalog.ts works out each at "now"): the same
// every day, at these local times. Every number is made up, with real
// airline and airport codes so the reference data matches.

export interface FakeAirport {
  iata: string;
  timeZone: string;
  latitude: number;
  longitude: number;
  city: string;
}

const airport = (
  iata: string,
  timeZone: string,
  latitude: number,
  longitude: number,
  city: string,
): FakeAirport => ({ iata, timeZone, latitude, longitude, city });

export const FAKE_AIRPORTS: Record<string, FakeAirport> = {
  KSFO: airport('SFO', 'America/Los_Angeles', 37.6198, -122.3748, 'San Francisco'),
  KLAX: airport('LAX', 'America/Los_Angeles', 33.9425, -118.4081, 'Los Angeles'),
  KOAK: airport('OAK', 'America/Los_Angeles', 37.7213, -122.2208, 'Oakland'),
  KSEA: airport('SEA', 'America/Los_Angeles', 47.4502, -122.3088, 'Seattle'),
  KEWR: airport('EWR', 'America/New_York', 40.6925, -74.1687, 'Newark'),
  KJFK: airport('JFK', 'America/New_York', 40.6398, -73.7789, 'New York'),
  KMCO: airport('MCO', 'America/New_York', 28.4294, -81.309, 'Orlando'),
  KMDW: airport('MDW', 'America/Chicago', 41.786, -87.7524, 'Chicago'),
  KBNA: airport('BNA', 'America/Chicago', 36.1245, -86.6782, 'Nashville'),
  YMML: airport('MEL', 'Australia/Melbourne', -37.6733, 144.8433, 'Melbourne'),
  EGLL: airport('LHR', 'Europe/London', 51.4706, -0.4619, 'London'),
  LPPT: airport('LIS', 'Europe/Lisbon', 38.7813, -9.1359, 'Lisbon'),
};

/** The runways the made-up flights take off from and land on: real ones, always the same. */
const FAKE_RUNWAYS: Record<string, { off: string; on: string }> = {
  KSFO: { off: '1R', on: '28R' },
  KLAX: { off: '25R', on: '24R' },
  KOAK: { off: '30', on: '30' },
  KSEA: { off: '16L', on: '16R' },
  KEWR: { off: '22R', on: '22L' },
  KJFK: { off: '31L', on: '22L' },
  YMML: { off: '34', on: '16' },
  EGLL: { off: '27R', on: '27L' },
};

/** An airport's made-up runways; none where there are none, as a provider may say nothing. */
export const fakeRunways = (icao: string): { off: string | null; on: string | null } =>
  FAKE_RUNWAYS[icao] ?? { off: null, on: null };

/** Where a diverted fake flight goes instead. */
export const DIVERSION_AIRPORT = 'KOAK';
/** How late a delayed one is, known 3 hours before. */
export const DELAY_MINUTES = 25;

export interface Template {
  airline: string;
  airlineIata: string;
  number: string;
  origin: string;
  destination: string;
  /** Local "HH:mm" at the origin. */
  departs: string;
  /** Gate to gate. */
  blockMinutes: number;
  aircraft: string;
  registration: string;
  scenario: 'normal' | 'delayed' | 'cancelled' | 'diverted';
  gate: string;
  /** For a gate change: the gate it moves to, an hour before. */
  gateChange?: string;
  terminal?: string;
  arrivalGate: string;
  arrivalTerminal?: string;
  baggage: string;
  codeshares?: string[];
  /** The flight (airline+number) the same plane flies in on. */
  inbound?: string;
}

const united = { airline: 'UAL', airlineIata: 'UA' };

/** Every day's flights. */
export const TEMPLATES: Template[] = [
  // Tonight's long one, its plane flying in from LA first.
  {
    ...united,
    number: '60',
    origin: 'KSFO',
    destination: 'YMML',
    departs: '22:55',
    blockMinutes: 940,
    aircraft: 'B789',
    registration: 'N27965',
    scenario: 'normal',
    gate: 'G98',
    terminal: 'I',
    arrivalGate: '9',
    arrivalTerminal: '2',
    baggage: '3',
    codeshares: ['ANZ9060', 'ACA5641'],
    inbound: 'UAL1176',
  },
  {
    ...united,
    number: '1176',
    origin: 'KLAX',
    destination: 'KSFO',
    departs: '17:30',
    blockMinutes: 85,
    aircraft: 'B789',
    registration: 'N27965',
    scenario: 'normal',
    gate: '71A',
    terminal: '7',
    arrivalGate: 'F12',
    arrivalTerminal: '3',
    baggage: '4',
    inbound: 'UAL1175',
  },
  {
    ...united,
    number: '1175',
    origin: 'KSFO',
    destination: 'KLAX',
    departs: '14:30',
    blockMinutes: 85,
    aircraft: 'B789',
    registration: 'N27965',
    scenario: 'normal',
    gate: 'F9',
    terminal: '3',
    arrivalGate: '74',
    arrivalTerminal: '7',
    baggage: '6',
  },
  // Late, and moved to another gate.
  {
    ...united,
    number: '2012',
    origin: 'KEWR',
    destination: 'KSFO',
    departs: '17:05',
    blockMinutes: 380,
    aircraft: 'B39M',
    registration: 'N37522',
    scenario: 'delayed',
    gate: 'C71',
    gateChange: 'C93',
    terminal: 'C',
    arrivalGate: 'F12',
    arrivalTerminal: '3',
    baggage: '4',
  },
  // Sold as AF 2390 and KL 6037 too.
  {
    airline: 'DAL',
    airlineIata: 'DL',
    number: '671',
    origin: 'KJFK',
    destination: 'KLAX',
    departs: '08:00',
    blockMinutes: 375,
    aircraft: 'A321',
    registration: 'N392DN',
    scenario: 'normal',
    gate: 'B24',
    terminal: '4',
    arrivalGate: '23',
    arrivalTerminal: '3',
    baggage: '2',
    codeshares: ['AFR2390', 'KLM6037'],
  },
  // One number, two legs, one plane.
  {
    airline: 'SWA',
    airlineIata: 'WN',
    number: '1234',
    origin: 'KMDW',
    destination: 'KBNA',
    departs: '07:00',
    blockMinutes: 105,
    aircraft: 'B38M',
    registration: 'N8712L',
    scenario: 'normal',
    gate: 'A5',
    arrivalGate: 'C3',
    baggage: '7',
  },
  {
    airline: 'SWA',
    airlineIata: 'WN',
    number: '1234',
    origin: 'KBNA',
    destination: 'KMCO',
    departs: '09:30',
    blockMinutes: 110,
    aircraft: 'B38M',
    registration: 'N8712L',
    scenario: 'normal',
    gate: 'C3',
    arrivalGate: 'A41',
    baggage: '12',
    inbound: 'SWA1234',
  },
  {
    airline: 'AAL',
    airlineIata: 'AA',
    number: '100',
    origin: 'KJFK',
    destination: 'EGLL',
    departs: '18:15',
    blockMinutes: 410,
    aircraft: 'B77W',
    registration: 'N717AN',
    scenario: 'cancelled',
    gate: '8',
    terminal: '8',
    arrivalGate: 'C64',
    arrivalTerminal: '3',
    baggage: '9',
  },
  {
    airline: 'ASA',
    airlineIata: 'AS',
    number: '330',
    origin: 'KSEA',
    destination: 'KSFO',
    departs: '12:00',
    blockMinutes: 130,
    aircraft: 'B739',
    registration: 'N413AS',
    scenario: 'diverted',
    gate: 'D2',
    arrivalGate: 'B6',
    arrivalTerminal: '2',
    baggage: '5',
  },
  {
    airline: 'TAP',
    airlineIata: 'TP',
    number: '202',
    origin: 'KEWR',
    destination: 'LPPT',
    departs: '18:25',
    blockMinutes: 410,
    aircraft: 'A339',
    registration: 'CS-TUA',
    scenario: 'normal',
    gate: 'B51',
    terminal: 'B',
    arrivalGate: '14',
    arrivalTerminal: '1',
    baggage: '8',
  },
  // San Francisco to Los Angeles every hour, 06:00 to 21:00: whatever the
  // time, one of these is in each phase.
  ...Array.from({ length: 16 }, (_, index): Template => {
    const hour = 6 + index;
    return {
      ...united,
      number: String(2100 + hour),
      origin: 'KSFO',
      destination: 'KLAX',
      departs: `${String(hour).padStart(2, '0')}:00`,
      blockMinutes: 85,
      aircraft: 'A320',
      registration: `N4${String(hour).padStart(2, '0')}UA`,
      scenario: 'normal',
      gate: `E${(hour % 12) + 1}`,
      terminal: '3',
      arrivalGate: `7${(hour % 9) + 1}`,
      arrivalTerminal: '7',
      baggage: String((hour % 6) + 1),
    };
  }),
];

export const ident = (template: Pick<Template, 'airline' | 'number'>) =>
  `${template.airline}${template.number}`;

export function fakeAirport(icao: string): FakeAirport {
  const found = FAKE_AIRPORTS[icao];
  if (found === undefined) {
    throw new Error(`The fake catalog has no airport ${icao}`);
  }
  return found;
}
