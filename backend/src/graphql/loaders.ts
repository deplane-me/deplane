import DataLoader from 'dataloader';
import type { GraphQLFormattedError } from 'graphql';

import type { DataSource } from '../data-source.js';
import type { History } from '../flights/history.js';
import type { FlightRecord } from '../flights/record.js';
import type { CallRow, ChangeRow, FlightStore } from '../flights/store.js';
import type { AirlineRow, AirportRow, ReferenceService } from '../reference/reference.service.js';
import type { LeavePlan } from '../sourced/gate.js';
import type { Role } from '../users/users.service.js';

/** Whether the caller has each leg saved (a record's `saved` is anyone's). */
const savedByMe = (dataSource: DataSource, userId: string, store: FlightStore) =>
  new DataLoader<string, boolean>(async (legIds) => {
    const mine = new Set(await store.savedLegIds(dataSource, userId, legIds));
    return legIds.map((id) => mine.has(id));
  });

/** When the caller leaves for each leg (setLeaveBy), or undefined with no plan of theirs. */
const leaveByMe = (dataSource: DataSource, userId: string, store: FlightStore) =>
  new DataLoader<string, LeavePlan | undefined>(async (legIds) => {
    const plans = await store.leavePlans(dataSource, userId, legIds);
    return legIds.map((id) => plans.get(id));
  });

/**
 * One set per request, in its data source: a list of flights asks for its
 * airlines, airports, inbound flights, changes, provider calls and
 * histories in one query each, not one per flight.
 */
export function createLoaders(
  dataSource: DataSource,
  userId: string,
  reference: ReferenceService,
  store: FlightStore,
) {
  return {
    savedByMe: savedByMe(dataSource, userId, store),
    /** Whether the caller tracks each leg for a friend: whose it is (null: they didn't say), or undefined when not. */
    forFriendByMe: new DataLoader<string, { friendName: string | null } | undefined>(
      async (legIds) => {
        const marked = await store.forFriendLegs(dataSource, userId, legIds);
        return legIds.map((id) =>
          marked.has(id) ? { friendName: marked.get(id) ?? null } : undefined,
        );
      },
    ),
    leaveByMe: leaveByMe(dataSource, userId, store),
    airline: new DataLoader<string, AirlineRow | null>(async (icaos) => {
      const rows = await reference.airlinesByIcao(icaos);
      return icaos.map((icao) => rows.find((row) => row.icao === icao) ?? null);
    }),
    airport: new DataLoader<string, AirportRow | null>(async (icaos) => {
      const rows = await reference.airportsByIcao(icaos);
      return icaos.map((icao) => rows.find((row) => row.icao === icao) ?? null);
    }),
    record: new DataLoader<string, FlightRecord | null>(async (legIds) => {
      const records = await store.records(dataSource, legIds);
      return legIds.map((id) => records.find((record) => record.legId === id) ?? null);
    }),
    changes: new DataLoader<string, ChangeRow[]>(async (legIds) => {
      const byLeg = await store.changes(dataSource, legIds);
      return legIds.map((id) => byLeg.get(id) ?? []);
    }),
    calls: new DataLoader<string, CallRow[]>(async (legIds) => {
      const byLeg = await store.calls(dataSource, legIds);
      return legIds.map((id) => byLeg.get(id) ?? []);
    }),
    history: new DataLoader<FlightRecord, History | null, string>(
      async (records) => {
        const byId = await store.histories(dataSource, records);
        return records.map((record) => byId.get(record.id) ?? null);
      },
      { cacheKeyFn: (record) => record.id },
    ),
  };
}

type Loaders = ReturnType<typeof createLoaders>;

export interface GraphqlContext {
  /** The id of the API key the request came with (pairedDevices' `current`); null with none (OPEN_ACCESS). */
  apiKeyId: string | null;
  /**
   * On a Preview Server, the device whose sandbox this is (X-Deplane-Device:
   * preview/sandbox.ts); its data source is then `preview:<id>`. Null otherwise.
   */
  previewDevice: string | null;
  /** The user asking (access/access.ts's Caller): whose saved flights it reads and writes. */
  userId: string;
  /** owner or member (users/member-guard.ts). */
  role: Role;
  /** The request's data source (X-Flights-Mode: src/data-source.ts). Every resolver works in it. */
  dataSource: DataSource;
  loaders: Loaders;
  /** Errors to answer beside a field's data (soft-errors.ts). */
  softErrors: GraphQLFormattedError[];
}
