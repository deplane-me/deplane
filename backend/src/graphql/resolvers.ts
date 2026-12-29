import { AIRPORT_RESOLVERS } from './airports.resolvers.js';
import { ArrivalResolver } from './arrival.resolver.js';
import { EXTRA_RESOLVERS } from './extras.resolvers.js';
import { FlightRelationsResolver } from './flight-relations.resolver.js';
import { FlightResolver } from './flight.resolver.js';
import { MutationResolver } from './mutation.resolver.js';
import { PUSH_RESOLVERS } from './push.resolvers.js';
import { QueryResolver } from './query.resolver.js';
import { SpendResolver } from './spend.resolver.js';
import { UsageResolver } from './usage.resolver.js';

/** The schema's resolvers, in the order their fields are printed. */
export const RESOLVERS = [
  QueryResolver,
  UsageResolver,
  SpendResolver,
  MutationResolver,
  ...PUSH_RESOLVERS,
  FlightResolver,
  ArrivalResolver,
  FlightRelationsResolver,
  ...AIRPORT_RESOLVERS,
  ...EXTRA_RESOLVERS,
];
