import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ConditionsFetcher } from './conditions.service.js';
import { FlightDataModule } from './flight-data.module.js';
import { FollowService } from './follow.service.js';
import { InboundService } from './inbound.service.js';
import { LegPoller } from './leg-poller.service.js';
import { PollerService } from './poller.service.js';
import { RefreshService } from './refresh.service.js';
import { TrackingService } from './tracking.service.js';

/** Keeping saved and followed flights current: the tracking rows, follows, refreshes, the inbound plane, airports' conditions, the poller. */
@Module({
  imports: [DatabaseModule, FlightDataModule],
  providers: [
    TrackingService,
    FollowService,
    RefreshService,
    InboundService,
    ConditionsFetcher,
    LegPoller,
    PollerService,
  ],
  exports: [TrackingService, FollowService, RefreshService, PollerService],
})
export class TrackingModule {}
