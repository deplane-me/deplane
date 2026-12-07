import { AirportConditionsResolver } from './airports.resolver.js';
import { EXTRA_RESOLVERS } from './extras.resolvers.js';
import { FlightRelationsResolver } from './flight-relations.resolver.js';
import { FlightResolver } from './flight.resolver.js';
import { MutationResolver } from './mutation.resolver.js';
import { NoticeResolver } from './notice.resolver.js';
import { PushResolver } from './push.resolver.js';
import { QueryResolver } from './query.resolver.js';
import { SpendResolver } from './spend.resolver.js';
import { UsageResolver } from './usage.resolver.js';

/** The schema's resolvers, in the order their fields are printed. */
export const RESOLVERS = [
  QueryResolver,
  UsageResolver,
  SpendResolver,
  MutationResolver,
  PushResolver,
  FlightResolver,
  FlightRelationsResolver,
  NoticeResolver,
  AirportConditionsResolver,
  ...EXTRA_RESOLVERS,
];
