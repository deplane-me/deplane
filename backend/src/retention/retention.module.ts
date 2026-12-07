import { Module } from '@nestjs/common';

import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { RetentionService } from './retention.service.js';

/** FlightAware's raw data kept no longer than its licenses allow (retention.service.ts). */
@Module({
  imports: [DatabaseModule, ProvidersModule],
  providers: [Clock, RetentionService],
  exports: [RetentionService],
})
export class RetentionModule {}
