import { Args, ResolveField, Resolver } from '@nestjs/graphql';

import { badInput } from '../errors.js';
import { isTimeZone } from '../time.js';
import { UptimeService } from '../uptime/uptime.service.js';
import { ServerInfo } from './models/server.js';
import { ServerUptime } from './models/uptime.js';

/** How many of the 30 days' downtimes serverInfo.uptime lists. */
const SHOWN_DOWNTIMES = 20;

/**
 * serverInfo.uptime (added): the server's own heartbeat record
 * (uptime/uptime.service.ts), the last 30 days in the zone asked for. As
 * readable as the rest of serverInfo: a member's, open access's, and a
 * Preview Server's too (its own real uptime).
 */
@Resolver(() => ServerInfo)
export class ServerUptimeResolver {
  constructor(private readonly uptimes: UptimeService) {}

  @ResolveField(() => ServerUptime, {
    nullable: true,
    description:
      'Added: how reliably this server has been up, the last 30 days, from its own heartbeat (every minute it runs, it notes so). Null with no database. A server without the field doesn’t record its uptime.',
  })
  async uptime(
    @Args('timeZone', {
      defaultValue: 'UTC',
      description:
        'The IANA zone whose days to count in, as the app shows them: America/New_York. UTC by default.',
    })
    timeZone: string,
  ): Promise<ServerUptime | null> {
    if (!isTimeZone(timeZone)) {
      throw badInput('timeZone isn’t an IANA time zone, as America/New_York is.');
    }
    const summary = await this.uptimes.summary(timeZone);
    if (summary === null) {
      return null;
    }
    const { downtimes, ...rest } = summary;
    return {
      ...rest,
      downtimeCount: downtimes.length,
      downtimes: downtimes.slice(0, SHOWN_DOWNTIMES),
    };
  }
}
