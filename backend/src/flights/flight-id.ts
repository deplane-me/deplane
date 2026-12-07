import { badInput } from '../errors.js';
import { isLocalDate } from '../time.js';

// A flight's id is its natural key, the same before and after it's saved:
// {operating airline ICAO}{number}-{origin ICAO}-{local departure date},
// UAL60-KSFO-2026-11-27. Never the scheduled time, which airlines change.

export interface FlightKey {
  airlineIcao: string;
  flightNumber: string;
  originIcao: string;
  localDepartureDate: string;
}

// Numbers up to five digits: real ones have four at most, preview flights
// (providers/fake/synthesized.ts) go to 99999.
const ID = /^([A-Z0-9]{3})(\d{1,5}[A-Z]?)-([A-Z0-9]{3,4})-(\d{4}-\d{2}-\d{2})$/u;
const FLIGHT_NUMBER = /^\d{1,5}[A-Z]?$/u;

export const flightId = (key: FlightKey): string =>
  `${key.airlineIcao}${key.flightNumber}-${key.originIcao}-${key.localDepartureDate}`;

/** The key in an id, or undefined when it isn't one. */
export function parseFlightId(id: string): FlightKey | undefined {
  const match = ID.exec(id);
  if (match === null) {
    return undefined;
  }
  const [, airlineIcao = '', flightNumber = '', originIcao = '', localDepartureDate = ''] = match;
  if (!isLocalDate(localDepartureDate)) {
    return undefined;
  }
  return { airlineIcao, flightNumber, originIcao, localDepartureDate };
}

/** The key in an id, or a BAD_INPUT saying it isn't one. */
export function keyOf(id: string): FlightKey {
  const key = parseFlightId(id);
  if (key === undefined) {
    throw badInput(`“${id}” isn’t a flight id.`);
  }
  return key;
}

/** A number as typed ("0060", "60", " 60a") as the provider writes it: 60, 60A. */
export function normalizeFlightNumber(input: string): string | undefined {
  const trimmed = input
    .trim()
    .toUpperCase()
    .replace(/^0+(?=\d)/u, '');
  return FLIGHT_NUMBER.test(trimmed) ? trimmed : undefined;
}

/** An ICAO ident (ACA6060) as airline and number, or undefined. */
export function splitIdent(ident: string): { airline: string; number: string } | undefined {
  const match = /^([A-Z]{3})(\d{1,4}[A-Z]?)$/u.exec(ident);
  return match === null ? undefined : { airline: match[1] ?? '', number: match[2] ?? '' };
}
