import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import type { FlightRecord } from '../flights/store.js';
import { Friends } from '../invites/friends.service.js';
import type { GraphqlContext } from './loaders.js';
import { Flight } from './models/flight.js';
import { PersonRef } from './models/people.js';
import { askerOf } from './people.resolver.js';

/** Flight.followers (added): who follows a flight, for its sharer and the owner. */
@Resolver(() => Flight)
export class FollowersResolver {
  constructor(private readonly friends: Friends) {}

  @ResolveField(() => [PersonRef], {
    nullable: true,
    description:
      'Added: who follows this flight (friends it was shared with): for the owner, everyone; for a user who shared it, their share’s followers; null for anyone else.',
  })
  followers(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<PersonRef[] | null> {
    return flight.legId === null
      ? Promise.resolve(null)
      : this.friends.followers(context.dataSource, flight.legId, askerOf(context));
  }
}
