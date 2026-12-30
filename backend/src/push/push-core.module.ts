import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { ServerIdModule } from '../server/server-id.module.js';
import { AlertPlanner } from './alert-planner.service.js';
import { ApnsService } from './apns.service.js';
import { PushIdentity } from './identity.service.js';
import {
  CheckinReminder,
  LeaveAlerts,
  LeaveReach,
  LiveActivityRedrawer,
  LiveActivityStarter,
} from './minute-jobs.js';
import { PushPlanner } from './planner.service.js';
import { RefreshPlanner } from './refresh-planner.service.js';

/**
 * APNs, the planners, the starter, the redraw, the check-in reminders and the leave alerts: what the flight data's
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
    LeaveAlerts,
    LeaveReach,
  ],
  exports: [
    ApnsService,
    AlertPlanner,
    PushPlanner,
    LiveActivityStarter,
    LiveActivityRedrawer,
    CheckinReminder,
    LeaveAlerts,
    LeaveReach,
  ],
})
export class PushCoreModule {}
