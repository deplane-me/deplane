import { type Template, US_LINES } from './timetable.js';

// The mock's data source: airlines and the timetable it makes flights from (its
// airports are in airports.ts, most of its lines in timetable.ts). Airlines'
// codes and names are public facts; the timetable, registrations and gates are
// made up (none of it is FlightAware's data).

export interface Airline {
  icao: string;
  iata: string;
  name: string;
  callsign: string;
  country: string;
  url: string;
}

const AIRLINES: Airline[] = [
  {
    icao: 'UAL',
    iata: 'UA',
    name: 'United Airlines',
    callsign: 'UNITED',
    country: 'US',
    url: 'https://www.united.com',
  },
  {
    icao: 'AAL',
    iata: 'AA',
    name: 'American Airlines',
    callsign: 'AMERICAN',
    country: 'US',
    url: 'https://www.aa.com',
  },
  {
    icao: 'DAL',
    iata: 'DL',
    name: 'Delta Air Lines',
    callsign: 'DELTA',
    country: 'US',
    url: 'https://www.delta.com',
  },
  {
    icao: 'JBU',
    iata: 'B6',
    name: 'JetBlue Airways',
    callsign: 'JETBLUE',
    country: 'US',
    url: 'https://www.jetblue.com',
  },
  {
    icao: 'SWA',
    iata: 'WN',
    name: 'Southwest Airlines',
    callsign: 'SOUTHWEST',
    country: 'US',
    url: 'https://www.southwest.com',
  },
  {
    icao: 'ASA',
    iata: 'AS',
    name: 'Alaska Airlines',
    callsign: 'ALASKA',
    country: 'US',
    url: 'https://www.alaskaair.com',
  },
  {
    icao: 'BAW',
    iata: 'BA',
    name: 'British Airways',
    callsign: 'SPEEDBIRD',
    country: 'GB',
    url: 'https://www.britishairways.com',
  },
  {
    icao: 'DLH',
    iata: 'LH',
    name: 'Lufthansa',
    callsign: 'LUFTHANSA',
    country: 'DE',
    url: 'https://www.lufthansa.com',
  },
  {
    icao: 'AFR',
    iata: 'AF',
    name: 'Air France',
    callsign: 'AIRFRANS',
    country: 'FR',
    url: 'https://www.airfrance.com',
  },
  {
    icao: 'QFA',
    iata: 'QF',
    name: 'Qantas',
    callsign: 'QANTAS',
    country: 'AU',
    url: 'https://www.qantas.com',
  },
  {
    icao: 'ANZ',
    iata: 'NZ',
    name: 'Air New Zealand',
    callsign: 'NEW ZEALAND',
    country: 'NZ',
    url: 'https://www.airnewzealand.com',
  },
  {
    icao: 'RPA',
    iata: 'YX',
    name: 'Republic Airways',
    callsign: 'BRICKYARD',
    country: 'US',
    url: 'https://rjet.com',
  },
  {
    icao: 'KLM',
    iata: 'KL',
    name: 'KLM',
    callsign: 'KLM',
    country: 'NL',
    url: 'https://www.klm.com',
  },
];

/** The other airlines' lines: long-haul, to and from the US. */
const OTHER_LINES: Template[] = [
  {
    airline: 'BAW',
    number: '286',
    origin: 'KSFO',
    destination: 'EGLL',
    departs: '19:30',
    blockMinutes: 640,
    taxiOutMinutes: 18,
    taxiInMinutes: 10,
    aircraftType: 'A388',
    registration: 'G-XLEB',
    codeshares: ['AAL6981'],
  },
  {
    airline: 'DLH',
    number: '455',
    origin: 'EDDF',
    destination: 'KSFO',
    departs: '10:00',
    blockMinutes: 700,
    taxiOutMinutes: 20,
    taxiInMinutes: 10,
    aircraftType: 'B748',
    registration: 'D-ABYK',
    codeshares: ['UAL8835'],
  },
  {
    airline: 'AFR',
    number: '83',
    origin: 'LFPG',
    destination: 'KSFO',
    departs: '13:15',
    blockMinutes: 705,
    taxiOutMinutes: 20,
    taxiInMinutes: 10,
    aircraftType: 'B77W',
    registration: 'F-GZNT',
    codeshares: ['DAL8583'],
  },
  {
    airline: 'QFA',
    number: '12',
    origin: 'KLAX',
    destination: 'YSSY',
    departs: '23:30',
    blockMinutes: 900,
    taxiOutMinutes: 20,
    taxiInMinutes: 10,
    aircraftType: 'A388',
    registration: 'VH-OQK',
    codeshares: ['AAL7362'],
  },
  {
    airline: 'QFA',
    number: '11',
    origin: 'YSSY',
    destination: 'KLAX',
    departs: '11:00',
    blockMinutes: 815,
    taxiOutMinutes: 20,
    taxiInMinutes: 10,
    aircraftType: 'A388',
    registration: 'VH-OQK',
    codeshares: ['AAL7363'],
  },
  {
    airline: 'ANZ',
    number: '5',
    origin: 'NZAA',
    destination: 'KLAX',
    departs: '19:30',
    blockMinutes: 720,
    taxiOutMinutes: 15,
    taxiInMinutes: 10,
    aircraftType: 'B789',
    registration: 'ZK-NZQ',
    days: [0, 2, 4, 6],
  },
  {
    airline: 'KLM',
    number: '605',
    origin: 'KSFO',
    destination: 'LFPG',
    departs: '14:20',
    blockMinutes: 650,
    taxiOutMinutes: 18,
    taxiInMinutes: 10,
    aircraftType: 'B789',
    registration: 'PH-BHO',
    days: [1, 3, 5],
  },
];

/** The timetable: the US airlines' lines, then the others'. */
export const TEMPLATES: Template[] = [...US_LINES, ...OTHER_LINES];

const airlines = new Map<string, Airline>(
  AIRLINES.flatMap((item): [string, Airline][] => [
    [item.icao, item],
    [item.iata, item],
  ]),
);

/** An airline by its ICAO or IATA code. */
export const airlineOf = (code: string): Airline | undefined => airlines.get(code.toUpperCase());

/** The ICAO ident for a designator in either form (UA500 → UAL500), or null for neither. */
export function icaoIdent(designator: string): string | null {
  const match = /^([A-Z]{3}|[A-Z0-9]{2})(\d{1,4}[A-Z]?)$/u.exec(designator.toUpperCase());
  if (match === null) {
    return null;
  }
  const [, code = '', number = ''] = match;
  const airline = airlineOf(code);
  if (airline !== undefined) {
    return `${airline.icao}${number}`;
  }
  return code.length === 3 ? `${code}${number}` : null;
}

/** The IATA form of an ICAO ident (UAL500 → UA500), or null when the airline has none. */
export function iataIdent(icao: string): string | null {
  const airline = airlineOf(icao.slice(0, 3));
  return airline === undefined ? null : `${airline.iata}${icao.slice(3)}`;
}
