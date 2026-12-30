import { Module } from '@nestjs/common';

import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { TrackingModule } from '../flights/tracking.module.js';
import { PairingModule } from '../pairing/pairing.module.js';
import { UsersModule } from '../users/users.module.js';
import { TrialMaker } from './trial-maker.service.js';
import { TrialController } from './trial.controller.js';
import { Trials } from './trials.service.js';

/**
 * Starting a trial (GET and POST /api/trial). What a trial may do once it has
 * a key is where that's decided for everyone: its flights in
 * allowance.service.ts (flights/tracking.module.ts), its fields in
 * users/member-guard.ts, its searches in the ledger (sourced/across/spend.ts).
 */
@Module({
  imports: [DatabaseModule, UsersModule, TrackingModule, PairingModule],
  providers: [Clock, TrialMaker, Trials],
  controllers: [TrialController],
})
export class TrialModule {}
