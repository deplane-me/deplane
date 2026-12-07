import { Inject, Injectable } from '@nestjs/common';

import { type Observed, PROVIDERS, type Providers, type Purpose } from '../providers/provider.js';
import { IngestService, type Source } from './ingest.service.js';
import { type Placed, PlacementService } from './placement.service.js';
import { type FlightRecord } from './store.js';

/**
 * Asking the provider about a stored leg: only when it's polled (a read
 * shows what's stored). Always the leg's own data source's provider (record.dataSource).
 */
@Injectable()
export class RefreshService {
  constructor(
    private readonly placement: PlacementService,
    private readonly ingestion: IngestService,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /** Asks the provider about a stored leg now, and records what it says. */
  async refresh(record: FlightRecord, purpose: Purpose, source: Source): Promise<boolean> {
    const found = await this.providers.for(record.dataSource).leg(
      {
        externalId: record.externalId,
        airlineIcao: record.airlineIcao,
        flightNumber: record.flightNumber,
        originIcao: record.originIcao,
        localDepartureDate: record.localDepartureDate,
      },
      { purpose, legId: record.legId, maxWaitMs: 20_000 },
    );
    const placed = await this.matching(found, record);
    if (placed === undefined) {
      return false;
    }
    // The poll that asked plans the next one once it's done (leg-poller.service.ts).
    await this.ingestion.ingest(placed, { source, create: true });
    return true;
  }

  /** Of a provider's answer, the observation that is this leg: by its id, else by its key. */
  async matching(found: Observed[], record: FlightRecord): Promise<Placed | undefined> {
    const byId =
      record.externalId === null
        ? undefined
        : found.findLast((item) => item.observation.externalId === record.externalId);
    for (const item of byId === undefined ? found : [byId]) {
      const placed = await this.placement.place(record.dataSource, item);
      if (placed !== undefined && (byId !== undefined || placed.id === record.id)) {
        return placed;
      }
    }
    return undefined;
  }
}
