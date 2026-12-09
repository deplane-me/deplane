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

  @Mutation(() => Flight, {
    description:
      'Added: moves a flight you saved between your own and those you track for a friend (with whose it is, `friendName`, optional). A friend’s flight starts no Live Activity by itself and alerts only for taking off, landing, a cancellation or diversion and a delay of 30 minutes or more. BAD_INPUT for one you haven’t saved.',
  })
  setFlightForFriend(
    @Args('id', { type: () => ID }) id: string,
    @Args('forFriend') forFriend: boolean,
    @Context() context: GraphqlContext,
    @Args('friendName', { type: () => String, nullable: true }) friendName?: string | null,
  ) {
    return this.flights.markForFriend(context.dataSource, context.userId, id, {
      forFriend,
      friendName: friendName ?? null,
    });
  }

  @Mutation(() => Boolean, {
    description:
      'Takes a flight off yours; tracking stops when nobody has it. True if it was saved.',
  })
  removeFlight(@Args('id', { type: () => ID }) id: string, @Context() context: GraphqlContext) {
    return this.flights.remove(context.dataSource, context.userId, id);
  }
}
