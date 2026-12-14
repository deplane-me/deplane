import { Module } from '@nestjs/common';

import { Clock } from '../clock.js';
import { Database, DatabaseModule } from '../core/database/index.js';
import { LAYOUT_JOBS, type LayoutJobs } from '../jobs/jobs.js';
import { AirportLayouts, OVERPASS_FETCH } from './airport-layouts.service.js';
import { overpassFetch } from './guard.js';
import { LayoutQueue } from './layout-queue.service.js';
import { MatchCounter } from './match-counter.service.js';

/**
 * The airports' layouts from OpenStreetMap: queued (LayoutQueue) and
 * fetched by the jobs (as LAYOUT_JOBS), read by the API, and how well
 * flights match them counted (MatchCounter). Part of the reference data
 * (reference.module.ts), so wherever airports are, their layouts are.
 */
@Module({
  imports: [DatabaseModule],
  providers: [
    Clock,
    AirportLayouts,
    LayoutQueue,
    MatchCounter,
    { provide: OVERPASS_FETCH, useFactory: () => overpassFetch() },
    {
      provide: LAYOUT_JOBS,
      useFactory: (
        layouts: AirportLayouts,
        queue: LayoutQueue,
        counter: MatchCounter,
        database: Database,
      ): LayoutJobs => ({
        // The day's check (and the start's): the airports due, and match counts past their time.
        scheduleDue: async () => {
          await counter.prune(database.db);
          return queue.scheduleDue();
        },
        refresh: (icao) => layouts.refresh(icao),
      }),
      inject: [AirportLayouts, LayoutQueue, MatchCounter, Database],
    },
  ],
  exports: [AirportLayouts, LayoutQueue, MatchCounter, LAYOUT_JOBS],
})
export class AirportLayoutsModule {}
