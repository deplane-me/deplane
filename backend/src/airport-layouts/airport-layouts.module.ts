import { Module } from '@nestjs/common';

import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { LAYOUT_JOBS, type LayoutJobs } from '../jobs/jobs.js';
import { AirportLayouts, OVERPASS_FETCH } from './airport-layouts.service.js';
import { overpassFetch } from './guard.js';
import { LayoutQueue } from './layout-queue.service.js';

/**
 * The airports' layouts from OpenStreetMap: queued (LayoutQueue) and
 * fetched by the jobs (as LAYOUT_JOBS), read by the API. Part of the
 * reference data (reference.module.ts), so wherever airports are, their
 * layouts are.
 */
@Module({
  imports: [DatabaseModule],
  providers: [
    Clock,
    AirportLayouts,
    LayoutQueue,
    { provide: OVERPASS_FETCH, useFactory: () => overpassFetch() },
    {
      provide: LAYOUT_JOBS,
      useFactory: (layouts: AirportLayouts, queue: LayoutQueue): LayoutJobs => ({
        scheduleDue: () => queue.scheduleDue(),
        refresh: (icao) => layouts.refresh(icao),
      }),
      inject: [AirportLayouts, LayoutQueue],
    },
  ],
  exports: [AirportLayouts, LayoutQueue, LAYOUT_JOBS],
})
export class AirportLayoutsModule {}
