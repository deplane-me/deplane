import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import type { Position } from '../providers/provider.js';
import { flightPositions, sourced } from '../sourced/gate.js';
import type { FlightRecord } from './record.js';

/**
 * What a flight's page shows beyond the flight: its position, only ever as
 * stored. Nothing here asks the provider: a position is fetched by nothing
 * any more (the app works it out from the times). Each data source keeps its
 * own.
 */
@Injectable()
export class LiveService {
  constructor(private readonly database: Database) {}

  /** The stored position of a flight in the air, if one was ever stored. */
  async position(record: FlightRecord): Promise<Position | null> {
    const airborne =
      record.times.actualOff !== null &&
      record.times.actualOn === null &&
      (record.phase === 'en_route' || record.phase === 'diverted');
    if (!airborne || record.externalId === null) {
      return null;
    }
    const [stored] = await sourced(this.database.db, record.dataSource)
      .select()
      .from(flightPositions)
      .where(
        and(
          eq(flightPositions.provider, record.provider),
          eq(flightPositions.externalId, record.externalId),
        ),
      );
    return stored ?? null;
  }
}
