import type { DataSource } from '../data-source.js';
import type { Observed, ProviderName } from './observation.js';

export type { Observed, ProviderName } from './observation.js';
export { isPreview, type DataSource } from '../data-source.js';

/**
 * Why a call is made, which decides whose share of the budget it spends:
 * `track` is the saved flights' (polling and their refreshes, inbound
 * planes), and may use all of the monthly cap; everything else is
 * interactive and stops at the search share (AEROAPI_SEARCH_SHARE), so
 * searching can't starve the flights being tracked. So does `position`,
 * where a saved flight is while it taxis: a map goes without before a
 * flight's times do. `account` is a test of the key (free: it passes no
 * budget, only the rate limit).
 */
export type Purpose = 'track' | 'search' | 'refresh' | 'position' | 'reference' | 'account';

export interface CallContext {
  purpose: Purpose;
  legId?: string | null;
  /** How long to wait for the rate limit before giving up (ms). */
  maxWaitMs?: number;
}

export interface Position {
  at: Date;
  latitude: number;
  longitude: number;
  altitudeFeet: number | null;
  groundSpeedMph: number | null;
  heading: number | null;
}

export interface AirlineInfo {
  icao: string;
  iata: string | null;
  name: string;
  country: string | null;
}

export interface AirportInfo {
  icao: string;
  iata: string | null;
  lid: string | null;
  name: string;
  city: string | null;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  timeZone: string;
}

/** Which flight to fetch: by the provider's id once known, else its number and day. */
export interface LegRef {
  externalId: string | null;
  airlineIcao: string;
  flightNumber: string;
  originIcao: string;
  localDepartureDate: string;
}

/**
 * A source of flight data. AeroAPI is one adapter, the fake another; each
 * returns our own types (observation.ts), and records every call it makes in
 * the ledger, which enforces the budget and rate limit.
 */
export interface FlightProvider {
  readonly name: ProviderName;
  /**
   * Whether a number's flights on this local date can be asked for live
   * (byNumber asks for them, not only the timetable): asks nothing.
   */
  coversLive(localDate: string): boolean;
  /** A number's legs that leave on a local date. Marketing numbers find the operated flight. */
  byNumber(
    airlineIcao: string,
    flightNumber: string,
    localDate: string,
    context: CallContext,
  ): Promise<Observed[]>;
  /**
   * Flights from one airport to another, leaving on a local date (in the
   * origin's zone); to anywhere with no destination (iOS 1.0's search).
   */
  byRoute(
    route: {
      originIcao: string;
      destinationIcao: string | null;
      localDate: string;
      timeZone: string;
    },
    context: CallContext,
  ): Promise<Observed[]>;
  /** One leg now. Empty when the provider doesn't have it (yet). */
  leg(ref: LegRef, context: CallContext): Promise<Observed[]>;
  /** The provider's flight by its own id (an inbound plane's flight). */
  byExternalId(externalId: string, context: CallContext): Promise<Observed[]>;
  /**
   * Everywhere the provider's flight has been seen so far, on the ground too,
   * oldest first. Empty when it has none: not every plane is seen taxiing.
   */
  groundTrack(externalId: string, context: CallContext): Promise<Position[]>;
  /**
   * A number's own legs that left between two past instants, one page at
   * most (15 legs): its recent days, for the terminal it usually uses
   * (flights/usual-terminal.ts).
   */
  recentByNumber(
    airlineIcao: string,
    flightNumber: string,
    from: Date,
    to: Date,
    context: CallContext,
  ): Promise<Observed[]>;
  /** An aircraft's legs between two instants. */
  aircraftLegs(
    registration: string,
    from: Date,
    to: Date,
    context: CallContext,
  ): Promise<Observed[]>;
  airline(icao: string, context: CallContext): Promise<AirlineInfo | null>;
  airport(code: string, context: CallContext): Promise<AirportInfo | null>;
}

/**
 * The provider for each data source (src/data-source.ts): live's is FLIGHT_PROVIDER's,
 * a preview data source's always the fake (factories.ts). Nothing holds a provider
 * apart from a data source: whoever calls one names the data source it's for.
 */
export interface Providers {
  for(dataSource: DataSource): FlightProvider;
}

export const PROVIDERS = Symbol('PROVIDERS');
