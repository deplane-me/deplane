// The timetable's lines, made up (catalog.ts puts it together). Most of it is
// the US airlines', here; the other airlines' long-haul lines are in
// catalog.ts.

/** A timetable line: a number flown on the days given, at a local time. */
export interface Template {
  airline: string;
  number: string;
  origin: string;
  destination: string;
  /** Local time at the origin, HH:MM: gate out. */
  departs: string;
  /** Minutes from gate out to gate in, as scheduled. */
  blockMinutes: number;
  taxiOutMinutes: number;
  taxiInMinutes: number;
  aircraftType: string;
  /** Days of the week it flies, 0 = Sunday; every day when absent. */
  days?: number[];
  /** Marketing designators (ICAO) it's also sold as. */
  codeshares?: string[];
  /** The aircraft that flies it; a rotation shares one. */
  registration: string;
  /** The rotation's earlier leg (its ICAO ident), the same local date: the inbound plane. */
  inboundFrom?: string;
  /** A scenario it always flies (scenarios.ts); otherwise one picked from the seed each day. */
  scenario?: string;
}

/**
 * The US airlines' lines. Some always fly one scenario, so a preview always has
 * a delayed, a cancelled, a diverted flight to look at; the rest roll one
 * each day from the seed.
 */
export const US_LINES: Template[] = [
  {
    airline: 'UAL',
    number: '500',
    origin: 'KSFO',
    destination: 'KLAX',
    departs: '08:00',
    blockMinutes: 95,
    taxiOutMinutes: 15,
    taxiInMinutes: 10,
    aircraftType: 'B39M',
    registration: 'N37501',
    codeshares: ['ANZ9500'],
  },
  {
    airline: 'UAL',
    number: '501',
    origin: 'KLAX',
    destination: 'KSFO',
    departs: '10:30',
    blockMinutes: 90,
    taxiOutMinutes: 15,
    taxiInMinutes: 8,
    aircraftType: 'B39M',
    registration: 'N37501',
    inboundFrom: 'UAL500',
    scenario: 'gate-change',
  },
  {
    airline: 'UAL',
    number: '60',
    origin: 'KSFO',
    destination: 'YMML',
    departs: '22:55',
    blockMinutes: 940,
    taxiOutMinutes: 15,
    taxiInMinutes: 8,
    aircraftType: 'B789',
    registration: 'N24979',
    codeshares: ['ANZ9060'],
  },
  {
    airline: 'UAL',
    number: '1176',
    origin: 'KEWR',
    destination: 'KSFO',
    departs: '07:15',
    blockMinutes: 395,
    taxiOutMinutes: 22,
    taxiInMinutes: 9,
    aircraftType: 'B772',
    registration: 'N24979',
  },
  {
    airline: 'UAL',
    number: '2012',
    origin: 'KORD',
    destination: 'KDEN',
    departs: '13:40',
    blockMinutes: 170,
    taxiOutMinutes: 18,
    taxiInMinutes: 7,
    aircraftType: 'A320',
    registration: 'N4901U',
  },
  {
    airline: 'AAL',
    number: '100',
    origin: 'KJFK',
    destination: 'EGLL',
    departs: '18:15',
    blockMinutes: 410,
    taxiOutMinutes: 25,
    taxiInMinutes: 10,
    aircraftType: 'B77W',
    registration: 'N717AN',
    codeshares: ['BAW1511'],
  },
  {
    airline: 'AAL',
    number: '2400',
    origin: 'KDFW',
    destination: 'KORD',
    departs: '06:30',
    blockMinutes: 150,
    taxiOutMinutes: 15,
    taxiInMinutes: 10,
    aircraftType: 'A321',
    registration: 'N140AN',
    scenario: 'cancelled',
  },
  {
    airline: 'AAL',
    number: '32',
    origin: 'KLAX',
    destination: 'KJFK',
    departs: '11:15',
    blockMinutes: 330,
    taxiOutMinutes: 15,
    taxiInMinutes: 12,
    aircraftType: 'A321',
    registration: 'N115NN',
    codeshares: ['BAW4765', 'QFA3103'],
  },
  {
    airline: 'DAL',
    number: '400',
    origin: 'KATL',
    destination: 'KLAX',
    departs: '09:00',
    blockMinutes: 290,
    taxiOutMinutes: 20,
    taxiInMinutes: 10,
    aircraftType: 'B739',
    registration: 'N812DN',
    scenario: 'delayed',
    codeshares: ['AFR3400', 'KLM6400'],
  },
  {
    airline: 'DAL',
    number: '401',
    origin: 'KLAX',
    destination: 'KATL',
    departs: '15:30',
    blockMinutes: 270,
    taxiOutMinutes: 18,
    taxiInMinutes: 12,
    aircraftType: 'B739',
    registration: 'N812DN',
    inboundFrom: 'DAL400',
  },
  {
    airline: 'DAL',
    number: '1580',
    origin: 'KBOS',
    destination: 'KSEA',
    departs: '17:45',
    blockMinutes: 380,
    taxiOutMinutes: 18,
    taxiInMinutes: 8,
    aircraftType: 'A321',
    registration: 'N350DN',
    scenario: 'diverted',
  },
  {
    airline: 'JBU',
    number: '615',
    origin: 'KJFK',
    destination: 'KMCO',
    departs: '07:00',
    blockMinutes: 170,
    taxiOutMinutes: 25,
    taxiInMinutes: 8,
    aircraftType: 'A320',
    registration: 'N615JB',
    scenario: 'late-delay',
  },
  {
    airline: 'JBU',
    number: '916',
    origin: 'KMCO',
    destination: 'KJFK',
    departs: '12:30',
    blockMinutes: 160,
    taxiOutMinutes: 12,
    taxiInMinutes: 15,
    aircraftType: 'A320',
    registration: 'N615JB',
    inboundFrom: 'JBU615',
  },
  {
    airline: 'SWA',
    number: '1234',
    origin: 'KDAL',
    destination: 'KHOU',
    departs: '07:15',
    blockMinutes: 65,
    taxiOutMinutes: 10,
    taxiInMinutes: 5,
    aircraftType: 'B38M',
    registration: 'N8701Q',
    scenario: 'early',
  },
  {
    airline: 'SWA',
    number: '2210',
    origin: 'KOAK',
    destination: 'KDEN',
    departs: '14:05',
    blockMinutes: 150,
    taxiOutMinutes: 10,
    taxiInMinutes: 6,
    aircraftType: 'B737',
    registration: 'N7722B',
  },
  {
    airline: 'ASA',
    number: '300',
    origin: 'KSEA',
    destination: 'KSFO',
    departs: '06:00',
    blockMinutes: 125,
    taxiOutMinutes: 14,
    taxiInMinutes: 8,
    aircraftType: 'B738',
    registration: 'N530AS',
    scenario: 'runway-only',
  },
  {
    airline: 'ASA',
    number: '1971',
    origin: 'KSJC',
    destination: 'KSEA',
    departs: '16:20',
    blockMinutes: 120,
    taxiOutMinutes: 10,
    taxiInMinutes: 8,
    aircraftType: 'E75L',
    registration: 'N621QX',
  },
];
