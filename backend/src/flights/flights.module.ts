import { Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { FlightDataModule } from './flight-data.module.js';
import { FlightsService } from './flights.service.js';
import { LiveService } from './live.service.js';
import { MyFlightsService } from './my-flights.service.js';
import { PreviewSeedService } from './preview-seed.service.js';
import { SamePlaneService } from './same-plane.service.js';
import { SearchService } from './search.service.js';
import { TrackingModule } from './tracking.module.js';

/** What the API does with flights: search, one flight, saving, my flights, live data, the preview's seed. */
@Module({
  imports: [DatabaseModule, FlightDataModule, TrackingModule],
  providers: [
    SearchService,
    FlightsService,
    MyFlightsService,
    LiveService,
    PreviewSeedService,
    SamePlaneService,
  ],
  exports: [
    SearchService,
    FlightsService,
    MyFlightsService,
    LiveService,
    PreviewSeedService,
    SamePlaneService,
    FlightDataModule,
    TrackingModule,
  ],
})
export class FlightsModule {}
