import { AircraftResolver } from './aircraft.resolver.js';
import { ArrivalResolver } from './arrival.resolver.js';
import { FlightRelationsResolver } from './flight-relations.resolver.js';
import { FlightResolver } from './flight.resolver.js';
import { SamePlaneResolver } from './same-plane.resolver.js';

/** A flight, what hangs off it, and its plane. */
export const FLIGHT_RESOLVERS = [
  FlightResolver,
  ArrivalResolver,
  FlightRelationsResolver,
  AircraftResolver,
  SamePlaneResolver,
];
