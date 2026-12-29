import type { Phase } from '../flights/phase.js';
import type { AirlineRow, AirportRow } from '../reference/reference.service.js';
import { CallStatus } from './models/lists.js';
import { type Airline, type Airport, FlightPhase } from './models/reference.js';

const CALL_STATUS: Partial<Record<string, CallStatus>> = {
  pending: CallStatus.PENDING,
  ok: CallStatus.OK,
  error: CallStatus.ERROR,
};

/** provider_calls.status (the ledger writes pending, ok or error) as the schema's enum. */
export const callStatusOf = (status: string): CallStatus => CALL_STATUS[status] ?? CallStatus.ERROR;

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
 * coordinates: `coordinates` is null, as for the fallback (and no distance:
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
    coordinates: latitude === null || longitude === null ? null : { latitude, longitude },
    latitude: latitude ?? 0,
    longitude: longitude ?? 0,
  };
}
