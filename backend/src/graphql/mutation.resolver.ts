import { Args, Context, ID, Mutation, Resolver } from '@nestjs/graphql';

import { FlightsService } from '../flights/flights.service.js';
import type { GraphqlContext } from './loaders.js';
import { Flight } from './models/flight.js';

/** The mutations (CONTRACT.md): saving a flight and taking it off, in the request's data source. */
@Resolver()
export class MutationResolver {
  constructor(private readonly flights: FlightsService) {}

  @Mutation(() => Flight, {
    description:
      'Saves a flight (from a search result’s id) and starts tracking it. Saving twice is fine.',
  })
  addFlight(@Args('id', { type: () => ID }) id: string, @Context() context: GraphqlContext) {
    return this.flights.add(context.dataSource, context.userId, id);
  }

  @Mutation(() => Boolean, {
    description:
      'Takes a flight off yours; tracking stops when nobody has it. True if it was saved.',
  })
  removeFlight(@Args('id', { type: () => ID }) id: string, @Context() context: GraphqlContext) {
    return this.flights.remove(context.dataSource, context.userId, id);
  }
}
