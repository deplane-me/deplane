import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, lt, ne, or } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { flightState, owned, savedFlights } from '../sourced/gate.js';

@Injectable()
export class SamePlaneService {
  constructor(private readonly database: Database) {}

  /**
   * The user's own saved legs on the aircraft that left before `before`,
   * latest first: not the ones they track for a friend. Only as far back as
   * tail numbers are kept (retention/rules.ts).
   */
  async flownOnBefore(
    dataSource: DataSource,
    userId: string,
    registration: string,
    before: Date,
  ): Promise<string[]> {
    const rows = await owned(this.database.db, dataSource, userId)
      .select({ id: flightState.legId })
      .from(flightState)
      .innerJoin(savedFlights, eq(savedFlights.legId, flightState.legId))
      .where(
        and(
          eq(flightState.aircraftRegistration, registration),
          lt(flightState.scheduledOut, before),
          or(isNotNull(flightState.actualOut), isNotNull(flightState.actualOff)),
          ne(flightState.phase, 'cancelled'),
          eq(savedFlights.forFriend, false),
        ),
      )
      .orderBy(desc(flightState.scheduledOut));
    return rows.map((row) => row.id);
  }
}
