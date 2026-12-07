import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { Position, DataSource } from '../providers/provider.js';
import { ReferenceService } from '../reference/reference.service.js';
import { airportConditions, flightPositions, sourced } from '../sourced/gate.js';
import { POLL_SCHEDULE, type PollSchedule } from './poll-schedule.js';
import type { FlightRecord } from './record.js';

export type ConditionsRow = typeof airportConditions.$inferSelect;

export interface Notice {
  airportIcao: string;
  text: string;
}

/**
 * What a flight's page shows beyond the flight: its position and its
 * airports' conditions, only ever as stored. Nothing here asks the provider:
 * conditions are fetched by the saved flights' polls (conditions.service.ts),
 * and a position by nothing any more (the app works it out from the times).
 * Each data source keeps its own.
 */
@Injectable()
export class LiveService {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly reference: ReferenceService,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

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

  /** The stored conditions at these airports, those recent enough to be "now". */
  async conditions(dataSource: DataSource, codes: readonly string[]): Promise<ConditionsRow[]> {
    const icaos: string[] = [];
    for (const code of codes) {
      const airport = await this.reference.airport(code);
      if (airport !== undefined && !icaos.includes(airport.icao)) {
        icaos.push(airport.icao);
      }
    }
    const rows = await this.recent(dataSource, icaos, this.schedule.conditions.maxAge);
    return icaos
      .flatMap((icao) => rows.filter((row) => row.icao === icao))
      .filter((row) => row.operations !== null || row.notices.length > 0);
  }

  /** The data source's delay notices stored lately for these airports. */
  async notices(dataSource: DataSource, icaos: string[]): Promise<Notice[]> {
    const rows = await this.recent(dataSource, icaos, this.schedule.conditions.noticesFor);
    return rows.flatMap((row) => row.notices.map((text) => ({ airportIcao: row.icao, text })));
  }

  /** The data source's stored conditions at these airports, fetched in the last `within` minutes. */
  private recent(
    dataSource: DataSource,
    icaos: string[],
    within: number,
  ): Promise<ConditionsRow[]> {
    if (icaos.length === 0) {
      return Promise.resolve([]);
    }
    const since = new Date(this.clock.at(dataSource).getTime() - within * 60_000);
    return sourced(this.database.db, dataSource)
      .select()
      .from(airportConditions)
      .where(and(inArray(airportConditions.icao, icaos), gte(airportConditions.fetchedAt, since)));
  }
}
