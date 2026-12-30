import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import {
  forFriendLegs,
  type Executor,
  type LeavePlan,
  leavePlans,
  owned,
  savedLegs,
  setLeavePlan,
  watchersOf,
  sourced,
  flightChanges,
  flightDesignators,
  flightLegs,
  flightState,
  providerCalls,
  providerRefs,
  savedFlights,
  tracking,
} from '../sourced/gate.js';
import { addDays, hours } from '../time.js';
import { flightId } from './flight-id.js';
import { HISTORY_DAYS, type History, historyOf } from './history.js';
import { type FlightRecord, fromState, timesOf } from './record.js';

export type ChangeRow = typeof flightChanges.$inferSelect;
export type CallRow = typeof providerCalls.$inferSelect;
export { bySchedule, type FlightRecord, fromPlaced } from './record.js';
export type { DataSource } from '../data-source.js';

/**
 * Reading flights back: stored legs as records, in batches (the GraphQL
 * loaders use these). Every read is of one data source's rows, through the
 * gate (src/sourced/): a leg id from another data source finds nothing.
 */
@Injectable()
export class FlightStore {
  constructor(private readonly database: Database) {}

  /** The data source's records for stored legs, in the order asked. Legs without state are left out. */
  async records(dataSource: DataSource, legIds: readonly string[]): Promise<FlightRecord[]> {
    if (legIds.length === 0) {
      return [];
    }
    const [rows, designators, refs, saved, polls] = await this.rowsFor(dataSource, [
      ...new Set(legIds),
    ]);
    const byId = new Map(
      rows.map(({ flight_legs: leg, flight_state: state }) => {
        const ref = refs
          .filter((each) => each.legId === leg.id && each.provider === state.provider)
          .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return [
          leg.id,
          fromState(leg, state, {
            codeshares: designators
              .filter((each) => each.legId === leg.id)
              .map((each) => `${each.airlineIcao}${each.flightNumber}`)
              .toSorted(),
            externalId: ref?.externalId ?? null,
            saved: saved.some((each) => each.legId === leg.id),
            nextPollAt: polls.find((each) => each.legId === leg.id)?.nextPollAt ?? null,
          }),
        ];
      }),
    );
    return legIds.flatMap((id) => {
      const record = byId.get(id);
      return record === undefined ? [] : [record];
    });
  }

  /** The data source's rows a record is made from, for these legs. */
  private rowsFor(dataSource: DataSource, ids: string[]) {
    const db = sourced(this.database.db, dataSource);
    return Promise.all([
      db
        .select()
        .from(flightLegs)
        .innerJoin(flightState, eq(flightState.legId, flightLegs.id))
        .where(inArray(flightLegs.id, ids)),
      db
        .select()
        .from(flightDesignators)
        .where(
          and(inArray(flightDesignators.legId, ids), eq(flightDesignators.isOperating, false)),
        ),
      db.select().from(providerRefs).where(inArray(providerRefs.legId, ids)),
      // Saved or followed by anyone: what tracks it. Whether the caller has is the API's (graphql/loaders.ts).
      watchersOf(this.database.db, dataSource, ids),
      db.select().from(tracking).where(inArray(tracking.legId, ids)),
    ]);
  }

  async record(dataSource: DataSource, legId: string): Promise<FlightRecord | undefined> {
    return (await this.records(dataSource, [legId]))[0];
  }

  /** The legs anyone has saved in the data source. */
  savedByAnyone(dataSource: DataSource): Promise<string[]> {
    return savedLegs(this.database.db, dataSource);
  }

  /** The legs a user has saved in the data source (of `among`, if given). */
  async savedLegIds(
    dataSource: DataSource,
    userId: string,
    among?: readonly string[],
  ): Promise<string[]> {
    if (among?.length === 0) {
      return [];
    }
    const rows = await owned(this.database.db, dataSource, userId)
      .select({ legId: savedFlights.legId })
      .from(savedFlights)
      .where(among === undefined ? undefined : inArray(savedFlights.legId, [...among]));
    return rows.map((row) => row.legId);
  }

  /** Which of these legs the user tracks for a friend, and whose each is (for-friend.ts). */
  forFriendLegs(dataSource: DataSource, userId: string, among: readonly string[]) {
    return forFriendLegs(this.database.db, dataSource, userId, among);
  }

  /** When the user leaves for each of these legs, for those with a plan (leave-by.ts). */
  leavePlans(dataSource: DataSource, userId: string, among: readonly string[]) {
    return leavePlans(this.database.db, dataSource, userId, among);
  }

  /** Sets the user's plan for a leg, or clears it (null); false when they haven't saved it. */
  setLeavePlan(dataSource: DataSource, userId: string, legId: string, plan: LeavePlan | null) {
    return setLeavePlan(this.database.db, dataSource, userId, legId, plan);
  }

  /** The data source's stored legs a number is sold under (operating or codeshare) on a local date. */
  async legsByDesignator(
    dataSource: DataSource,
    airlineIcaos: string[],
    flightNumber: string,
    localDate: string,
  ) {
    const rows = await sourced(this.database.db, dataSource)
      .selectDistinct({ id: flightLegs.id })
      .from(flightDesignators)
      .innerJoin(flightLegs, eq(flightLegs.id, flightDesignators.legId))
      .where(
        and(
          inArray(flightDesignators.airlineIcao, airlineIcaos),
          eq(flightDesignators.flightNumber, flightNumber),
          eq(flightLegs.localDepartureDate, localDate),
        ),
      );
    return rows.map((row) => row.id);
  }

  /** Each of the data source's legs' changes, newest first. */
  async changes(
    dataSource: DataSource,
    legIds: readonly string[],
  ): Promise<Map<string, ChangeRow[]>> {
    const rows =
      legIds.length === 0
        ? []
        : await sourced(this.database.db, dataSource)
            .select()
            .from(flightChanges)
            .where(inArray(flightChanges.legId, [...legIds]))
            .orderBy(desc(flightChanges.createdAt), desc(flightChanges.id));
    const byLeg = new Map<string, ChangeRow[]>();
    for (const row of rows) {
      byLeg.set(row.legId, [...(byLeg.get(row.legId) ?? []), row]);
    }
    return byLeg;
  }

  /**
   * The data source's provider calls made for these legs (polls, refreshes, delay
   * lookups), newest first, by leg. A search's calls are on no leg.
   */
  async calls(dataSource: DataSource, legIds: readonly string[]): Promise<Map<string, CallRow[]>> {
    const rows =
      legIds.length === 0
        ? []
        : await sourced(this.database.db, dataSource)
            .select()
            .from(providerCalls)
            .where(inArray(providerCalls.legId, [...legIds]))
            .orderBy(desc(providerCalls.calledAt), desc(providerCalls.id));
    const byLeg = new Map<string, CallRow[]>();
    for (const row of rows) {
      if (row.legId !== null) {
        byLeg.set(row.legId, [...(byLeg.get(row.legId) ?? []), row]);
      }
    }
    return byLeg;
  }

  /**
   * Each flight's record on its route (same operating number, origin and
   * planned destination) over the 60 days before it, from the data source's stored
   * legs only.
   */
  async histories(
    dataSource: DataSource,
    records: readonly FlightRecord[],
  ): Promise<Map<string, History | null>> {
    const result = new Map<string, History | null>();
    if (records.length === 0) {
      return result;
    }
    const earliest = records
      .map((record) => addDays(record.localDepartureDate, -HISTORY_DAYS))
      .toSorted()[0];
    const rows = await sourced(this.database.db, dataSource)
      .select()
      .from(flightLegs)
      .innerJoin(flightState, eq(flightState.legId, flightLegs.id))
      .where(
        and(
          sql`(${flightLegs.operatingAirlineIcao}, ${flightLegs.flightNumber}, ${flightLegs.originIcao}) in (${sql.join(
            records.map(
              (record) =>
                sql`(${record.airlineIcao}, ${record.flightNumber}, ${record.originIcao})`,
            ),
            sql`, `,
          )})`,
          gte(flightLegs.localDepartureDate, earliest ?? '1970-01-01'),
        ),
      );
    for (const record of records) {
      const legs = rows
        .filter(
          ({ flight_legs: leg, flight_state: state }) =>
            leg.operatingAirlineIcao === record.airlineIcao &&
            leg.flightNumber === record.flightNumber &&
            leg.originIcao === record.originIcao &&
            state.plannedDestIcao === record.destinationIcao &&
            leg.localDepartureDate < record.localDepartureDate &&
            leg.localDepartureDate >= addDays(record.localDepartureDate, -HISTORY_DAYS),
        )
        .map(({ flight_legs: leg, flight_state: state }) => ({
          localDepartureDate: leg.localDepartureDate,
          phase: state.phase,
          times: timesOf(state),
        }));
      result.set(record.id, historyOf(legs));
    }
    return result;
  }

  /** The data source's legs of the aircraft that left in the 24 hours before `before`, latest first. */
  async aircraftLegsBefore(
    dataSource: DataSource,
    registration: string,
    before: Date,
    except: string[],
  ): Promise<string[]> {
    const rows = await sourced(this.database.db, dataSource)
      .select({ id: flightState.legId })
      .from(flightState)
      .where(
        and(
          eq(flightState.aircraftRegistration, registration),
          lt(flightState.scheduledOut, before),
          gte(flightState.scheduledOut, new Date(before.getTime() - hours(24))),
          ...except.map((id) => ne(flightState.legId, id)),
        ),
      )
      .orderBy(desc(flightState.scheduledOut));
    return rows.map((row) => row.id);
  }
}

/**
 * A leg's id as the API has it (flight-id.ts), for the audit trail, read
 * through `db`: a transaction's, inside one. The leg id itself if it's gone.
 */
export async function flightIdOf(
  db: Executor,
  dataSource: DataSource,
  legId: string,
): Promise<string> {
  const [leg] = await sourced(db, dataSource)
    .select()
    .from(flightLegs)
    .where(eq(flightLegs.id, legId));
  return leg === undefined
    ? legId
    : flightId({
        airlineIcao: leg.operatingAirlineIcao,
        flightNumber: leg.flightNumber,
        originIcao: leg.originIcao,
        localDepartureDate: leg.localDepartureDate,
      });
}
