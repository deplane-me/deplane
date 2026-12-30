import { ConfigService } from '@nestjs/config';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { Clock } from '../clock.js';
import type { Env } from '../env.js';
import type { FlightRecord } from '../flights/record.js';
import { SamePlaneService } from '../flights/same-plane.service.js';
import { cutoffOf } from '../retention/rules.js';
import type { GraphqlContext } from './loaders.js';
import { SamePlane } from './models/aircraft.js';
import { Flight } from './models/flight.js';

/** Whether the caller has been on a flight's plane before. */
@Resolver(() => Flight)
export class SamePlaneResolver {
  constructor(
    private readonly planes: SamePlaneService,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @ResolveField(() => SamePlane, {
    nullable: true,
    description:
      'Added: the caller’s own earlier flights on this plane, of those they saved. Null when its tail number isn’t known, or it’s a friend’s flight.',
  })
  async samePlane(
    @Parent() flight: FlightRecord,
    @Context() context: GraphqlContext,
  ): Promise<{ flights: FlightRecord[]; since: Date } | null> {
    const before = flight.times.scheduledOut ?? flight.times.scheduledOff;
    if (flight.registration === null || before === null) {
      return null;
    }
    if (
      flight.legId !== null &&
      (await context.loaders.forFriendByMe.load(flight.legId)) !== undefined
    ) {
      return null;
    }
    const ids = await this.planes.flownOnBefore(
      flight.dataSource,
      context.userId,
      flight.registration,
      before,
    );
    const records = await Promise.all(ids.map((id) => context.loaders.record.load(id)));
    return {
      flights: records.filter((record) => record !== null),
      since: cutoffOf(
        this.clock.at(flight.dataSource),
        this.config.get('FLIGHTAWARE_RETENTION_DAYS', { infer: true }),
      ),
    };
  }
}
