import { Inject, Injectable } from '@nestjs/common';

import { PROVIDERS, type Providers } from '../providers/provider.js';
import { IngestService } from './ingest.service.js';
import { PlacementService } from './placement.service.js';
import { POLL_SCHEDULE, type PollSchedule } from './poll-schedule.js';
import { aircraftDayOf, followsInbound, isFinished } from './polling.js';
import { RefreshService } from './refresh.service.js';
import { type FlightRecord, FlightStore } from './store.js';
import { TrackingService } from './tracking.service.js';

/**
 * The plane flying in, near departure (polling.ts, followsInbound): its
 * day's legs once (one call gives the inbound flight and the ones before
 * it), then the inbound flight alone at each poll until it's in. Part of
 * tracking: it spends the saved flights' share of the budget. In the
 * flight's own data source.
 */
@Injectable()
export class InboundService {
  constructor(
    private readonly placement: PlacementService,
    private readonly ingestion: IngestService,
    private readonly store: FlightStore,
    private readonly refresher: RefreshService,
    private readonly tracking: TrackingService,
    @Inject(PROVIDERS) private readonly providers: Providers,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  async follow(record: FlightRecord, now: Date): Promise<void> {
    const day = aircraftDayOf(record.times);
    if (
      record.legId === null ||
      record.registration === null ||
      day === null ||
      !followsInbound(record.phase, record.times, now)
    ) {
      return;
    }
    const { dataSource } = record;
    const provider = this.providers.for(dataSource);
    const context = { purpose: 'track' as const, legId: record.legId, maxWaitMs: 20_000 };
    if (!(await this.tracking.aircraftFetched(dataSource, record.legId))) {
      const legs = await provider.aircraftLegs(record.registration, day.from, day.to, context);
      for (const item of legs) {
        const placed = await this.placement.place(dataSource, item);
        if (placed !== undefined && placed.id !== record.id) {
          await this.ingestion.ingest(placed, { source: 'aircraft', create: true });
        }
      }
      await this.tracking.markAircraftFetched(dataSource, record.legId);
      await this.ingestion.linkInbound(dataSource, record.legId);
      return;
    }
    const inbound =
      record.inboundLegId === null
        ? undefined
        : await this.store.record(dataSource, record.inboundLegId);
    if (
      inbound === undefined ||
      inbound.externalId === null ||
      isFinished(inbound.phase, inbound.times, now, this.schedule)
    ) {
      return;
    }
    const found = await provider.byExternalId(inbound.externalId, context);
    const placed = await this.refresher.matching(found, inbound);
    if (placed !== undefined) {
      await this.ingestion.ingest(placed, { source: 'inbound', create: true });
    }
  }
}
