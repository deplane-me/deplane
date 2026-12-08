import { Module } from '@nestjs/common';

import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { UptimeDowntimesResolver } from '../graphql/uptime-downtimes.resolver.js';
import { ServerUptimeResolver } from '../graphql/uptime.resolver.js';
import { UptimeService } from './uptime.service.js';

/**
 * The server's own uptime (uptime.service.ts), and serverInfo.uptime's
 * resolvers over it. The app's alone (jobs.module.ts imports it): the CLI's
 * commands never load it, so they never beat.
 */
@Module({
  imports: [DatabaseModule],
  providers: [UptimeService, Clock, ServerUptimeResolver, UptimeDowntimesResolver],
})
export class UptimeModule {}
