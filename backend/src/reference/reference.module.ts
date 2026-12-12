import { Module } from '@nestjs/common';

import { AirportLayoutsModule } from '../airport-layouts/airport-layouts.module.js';
import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { ReferenceService } from './reference.service.js';
import { ReferenceSeed } from './seed.js';

/**
 * Airports and airlines: seeded at startup, looked up by code, filled in
 * lazily; and the airports' layouts from OpenStreetMap (airport-layouts/).
 */
@Module({
  imports: [DatabaseModule, ProvidersModule, AirportLayoutsModule],
  providers: [ReferenceSeed, ReferenceService],
  exports: [ReferenceService, AirportLayoutsModule],
})
export class ReferenceModule {}
