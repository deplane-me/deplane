import { AirportLayoutResolver } from './airport-layout.resolver.js';
import { AirportConditionsResolver } from './airports.resolver.js';
import { ArrivalGateResolver } from './arrival-gate.resolver.js';
import { DepartureGateResolver } from './departure-gate.resolver.js';

/** Airports: their conditions, their layouts from OpenStreetMap, and where a flight's gates are on them. */
export const AIRPORT_RESOLVERS = [
  AirportConditionsResolver,
  AirportLayoutResolver,
  DepartureGateResolver,
  ArrivalGateResolver,
];
