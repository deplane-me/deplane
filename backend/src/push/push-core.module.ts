import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { ServerIdModule } from '../server/server-id.module.js';
import { AlertPlanner } from './alert-planner.service.js';
import { ApnsService } from './apns.service.js';
import { PushIdentity } from './identity.service.js';
import { CheckinReminder, LiveActivityRedrawer, LiveActivityStarter } from './minute-jobs.js';
import { PushPlanner } from './planner.service.js';
import { RefreshPlanner } from './refresh-planner.service.js';

/**
 * APNs, the planners, the starter, the redraw and the check-in reminders: what the flight data's
 * write paths (ingest, saving, taking off) push through, in their own
 * transactions, and the minute's jobs that read only what's stored.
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
    LiveActivityRedrawer,
    CheckinReminder,
  ],
  exports: [
    ApnsService,
    AlertPlanner,
    PushPlanner,
    LiveActivityStarter,
    LiveActivityRedrawer,
    CheckinReminder,
  ],
})
export class PushCoreModule {}
