import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { FlightDataModule } from '../flights/flight-data.module.js';
import { TrackingModule } from '../flights/tracking.module.js';
import { SandboxesModule } from '../preview/sandboxes.module.js';
import { PushModule } from '../push/push.module.js';
import { RetentionModule } from '../retention/retention.module.js';
import { JobTasks } from './tasks.service.js';
import { JobWorker } from './worker.service.js';

/** The background work: Graphile Worker's schema, and its worker where POLLER=on. */
@Module({
  imports: [
    DatabaseModule,
    FlightDataModule,
    TrackingModule,
    PushModule,
    SandboxesModule,
    RetentionModule,
  ],
  providers: [JobWorker, JobTasks],
  exports: [JobWorker, JobTasks],
})
export class JobsModule {}
