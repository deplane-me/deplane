import { Module } from '@nestjs/common';

import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { LAYOUT_JOBS } from '../jobs/jobs.js';
import { AirportLayouts, OVERPASS_FETCH } from './airport-layouts.service.js';
import { overpassFetch } from './guard.js';

/**
 * The airports' layouts from OpenStreetMap: fetched by the jobs (as
 * LAYOUT_JOBS), read by the API. Part of the reference data
 * (reference.module.ts), so wherever airports are, their layouts are.
 */
@Module({
  imports: [DatabaseModule],
  providers: [
    Clock,
    AirportLayouts,
    { provide: OVERPASS_FETCH, useFactory: () => overpassFetch() },
    { provide: LAYOUT_JOBS, useExisting: AirportLayouts },
  ],
  exports: [AirportLayouts, LAYOUT_JOBS],
})
export class AirportLayoutsModule {}
