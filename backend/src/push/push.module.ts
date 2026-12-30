import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { FlightDataModule } from '../flights/flight-data.module.js';
import { ActivitiesService } from './activities.service.js';
import { DevicesService } from './devices.service.js';
import { PushCoreModule } from './push-core.module.js';
import { PushSend } from './send.service.js';
import { PushSender } from './sender.service.js';
import { TestNotificationService } from './test-notification.service.js';

/** Pushes: the devices and activities the app reports, a test alert, and the worker that sends the outbox. */
@Module({
  imports: [DatabaseModule, FlightDataModule, PushCoreModule],
  providers: [DevicesService, ActivitiesService, TestNotificationService, PushSend, PushSender],
  exports: [
    DevicesService,
    ActivitiesService,
    TestNotificationService,
    PushSender,
    // LeaveReach, for leaveBy's alertsDevice (graphql/leave-by-device.resolver.ts).
    PushCoreModule,
  ],
})
export class PushModule {}
