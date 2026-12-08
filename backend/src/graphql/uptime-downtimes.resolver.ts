import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { badInput } from '../errors.js';
import { ServerUptime, UptimeDowntime } from './models/uptime.js';

const DEFAULT_DOWNTIMES = 20;
const MAX_DOWNTIMES = 100;

/** ServerUptime's downtimes, newest first, as many as asked. */
@Resolver(() => ServerUptime)
export class UptimeDowntimesResolver {
  @ResolveField(() => [UptimeDowntime], {
    description: 'The times it was down in the 30 days, newest first.',
  })
  downtimes(
    @Parent() uptime: ServerUptime,
    @Args('limit', {
      type: () => Int,
      defaultValue: DEFAULT_DOWNTIMES,
      description: `At most this many, 1 to ${String(MAX_DOWNTIMES)}.`,
    })
    limit: number,
  ): UptimeDowntime[] {
    if (limit < 1 || limit > MAX_DOWNTIMES) {
      throw badInput(`limit is 1 to ${String(MAX_DOWNTIMES)}.`);
    }
    return uptime.all.slice(0, limit);
  }
}
