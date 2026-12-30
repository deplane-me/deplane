import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { TrialAllowance } from '../trial/allowance.service.js';
import { FlightDataModule } from './flight-data.module.js';
import { FollowService } from './follow.service.js';
import {
  FlightFollowUps,
  POLLING,
  PollerService,
  UsualTerminalService,
} from './polling.providers.js';
import { RefreshService } from './refresh.service.js';
import { SaveService } from './save.service.js';
import { TrackingService } from './tracking.service.js';

/** Keeping saved and followed flights current: the tracking rows, follows, refreshes, the inbound plane, the usual terminals and the airports' layouts a flight brings in, the poller. */
@Module({
  imports: [DatabaseModule, FlightDataModule],
  providers: [
    TrialAllowance,
    TrackingService,
    SaveService,
    FollowService,
    RefreshService,
    ...POLLING,
  ],
  exports: [
    TrialAllowance,
    TrackingService,
    SaveService,
    FollowService,
    RefreshService,
    PollerService,
    UsualTerminalService,
    FlightFollowUps,
  ],
})
export class TrackingModule {}
