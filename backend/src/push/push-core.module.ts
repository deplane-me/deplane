import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { ServerIdModule } from '../server/server-id.module.js';
import { AlertPlanner } from './alert-planner.service.js';
import { ApnsService } from './apns.service.js';
import { PushIdentity } from './identity.service.js';
import { PushPlanner } from './planner.service.js';
import { RefreshPlanner } from './refresh-planner.service.js';
import { LiveActivityStarter } from './starter.service.js';

/**
 * APNs, the planners and the starter: what the flight data's write paths
 * (ingest, saving, taking off) push through, in their own transactions.
 */
@Module({
  imports: [DatabaseModule, ProvidersModule, ServerIdModule],
  providers: [
    ApnsService,
    PushIdentity,
    AlertPlanner,
    RefreshPlanner,
    PushPlanner,
    LiveActivityStarter,
  ],
  exports: [ApnsService, PushPlanner, LiveActivityStarter],
})
export class PushCoreModule {}
