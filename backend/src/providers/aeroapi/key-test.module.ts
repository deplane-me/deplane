import { Module } from '@nestjs/common';

import { ProvidersModule } from '../providers.module.js';
import { KeyTestService } from './key-test.service.js';

/** Settings' Test Key: a FlightAware key tried on a free call, through live's ledger. */
@Module({
  imports: [ProvidersModule],
  providers: [KeyTestService],
  exports: [KeyTestService],
})
export class KeyTestModule {}
