import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, lt, min, ne, or } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { flightState, owned, savedFlights } from '../sourced/gate.js';

/** One of the user's own flights, not one they track for a friend, that left. */
const ownAndFlown = and(
  or(isNotNull(flightState.actualOut), isNotNull(flightState.actualOff)),
  ne(flightState.phase, 'cancelled'),
  eq(savedFlights.forFriend, false),
);

@Injectable()
export class SamePlaneService {
  constructor(private readonly database: Database) {}

  /**
   * The user's own saved legs on the aircraft that left before `before`,
   * latest first: not the ones they track for a friend.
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
          ownAndFlown,
        ),
      )
      .orderBy(desc(flightState.scheduledOut));
    return rows.map((row) => row.id);
  }

  /** When the earliest of the user's own flown legs with a known tail number was due to leave; null with none. */
  async knownSince(dataSource: DataSource, userId: string): Promise<Date | null> {
    const [row] = await owned(this.database.db, dataSource, userId)
      .select({ since: min(flightState.scheduledOut) })
      .from(flightState)
      .innerJoin(savedFlights, eq(savedFlights.legId, flightState.legId))
      .where(and(isNotNull(flightState.aircraftRegistration), ownAndFlown));
    return row?.since ?? null;
  }
}
