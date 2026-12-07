import type { Phase } from '../flights/phase.js';
import type { AirlineRow, AirportRow } from '../reference/reference.service.js';
import { type Airline, type Airport, FlightPhase, Operations } from './models/reference.js';

// Stored rows as the schema's types.

export const PHASE: Record<Phase, FlightPhase> = {
  scheduled: FlightPhase.SCHEDULED,
  departed: FlightPhase.DEPARTED,
  en_route: FlightPhase.EN_ROUTE,
  landed: FlightPhase.LANDED,
  arrived: FlightPhase.ARRIVED,
  cancelled: FlightPhase.CANCELLED,
  diverted: FlightPhase.DIVERTED,
};

const OPERATIONS: Record<string, Operations> = {
  normal: Operations.NORMAL,
  minor: Operations.MINOR,
  major: Operations.MAJOR,
};

export const operationsOf = (value: string | null): Operations | null =>
  value === null ? null : (OPERATIONS[value] ?? null);

/** An airline, or what's known of one not stored: its code as its name. */
export function airlineOf(row: AirlineRow | null, icao: string): Airline {
  return {
    icao,
    iata: row?.iata ?? null,
    name: row?.name ?? icao,
    callsign: null,
    alliance: null,
    phone: null,
    website: null,
  };
}

/**
 * An airport (flights only point at stored ones; the fallback is never
 * expected). One filled in from FlightAware and since reduced to its codes
 * (source `expired`, retention/) has its code as its name and no
 * coordinates: `coordinates` is null, and the deprecated non-null latitude
 * and longitude are 0, as for the fallback (and no distance:
 * flight.resolver.ts).
 */
export function airportOf(row: AirportRow | null, icao: string): Airport {
  const latitude = row?.latitude ?? null;
  const longitude = row?.longitude ?? null;
  return {
    icao,
    iata: row?.iata ?? null,
    name: row?.name ?? icao,
    city: row?.city ?? null,
    countryCode: row?.countryCode ?? null,
    timeZone: row?.timeZone ?? 'UTC',
    latitude: latitude ?? 0,
    longitude: longitude ?? 0,
    coordinates: latitude === null || longitude === null ? null : { latitude, longitude },
  };
}
