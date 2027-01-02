import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { FlightDataModule } from './flight-data.module.js';
import { FollowService } from './follow.service.js';
import {
  FlightFollowUps,
  GroundTrackService,
  POLLING,
  PollerService,
  UsualTerminalService,
} from './polling.providers.js';
import { RefreshService } from './refresh.service.js';
import { TrackingService } from './tracking.service.js';

/** Keeping saved and followed flights current: the tracking rows, follows, refreshes, the inbound plane, where a plane is while it taxis, the usual terminals and the airports' layouts a flight brings in, the poller. */
@Module({
  imports: [DatabaseModule, FlightDataModule],
  providers: [TrackingService, FollowService, RefreshService, ...POLLING],
  exports: [
    TrackingService,
    FollowService,
    RefreshService,
    PollerService,
    UsualTerminalService,
    FlightFollowUps,
    GroundTrackService,
  ],
})
export class TrackingModule {}
