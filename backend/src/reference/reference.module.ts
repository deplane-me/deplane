import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { ReferenceService } from './reference.service.js';
import { ReferenceSeed } from './seed.js';

/** Airports and airlines: seeded at startup, looked up by code, filled in lazily. */
@Module({
  imports: [DatabaseModule, ProvidersModule],
  providers: [ReferenceSeed, ReferenceService],
  exports: [ReferenceService],
})
export class ReferenceModule {}
