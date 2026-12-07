import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { PushCoreModule } from '../push/push-core.module.js';
import { ReferenceModule } from '../reference/reference.module.js';
import { AfterIngest } from './after-ingest.service.js';
import { IngestService } from './ingest.service.js';
import { PlacementService } from './placement.service.js';
import { SearchCache } from './search-cache.js';
import { FlightStore } from './store.js';

/**
 * The flight data itself: placing and writing observations, reading records,
 * the search cache. Its writes plan pushes in their own transactions
 * (PushCoreModule).
 */
@Module({
  imports: [DatabaseModule, ProvidersModule, ReferenceModule, PushCoreModule],
  providers: [PlacementService, IngestService, AfterIngest, FlightStore, SearchCache],
  exports: [
    PlacementService,
    IngestService,
    FlightStore,
    SearchCache,
    ProvidersModule,
    ReferenceModule,
    PushCoreModule,
  ],
})
export class FlightDataModule {}
