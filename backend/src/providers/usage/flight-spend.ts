import { and, count, eq, gte, inArray, sum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Database } from '../../core/database/index.js';
import { flightId } from '../../flights/flight-id.js';
import { airlines, airports } from '../../reference/reference.table.js';
import { flightLegs, flightState, providerCalls, sourced } from '../../sourced/gate.js';
import type { ProviderName, DataSource } from '../provider.js';
import {
  bySpend,
  NO_FLIGHT_LABEL,
  purposeSpend,
  type PurposeSpend,
  REMOVED_FLIGHTS_LABEL,
  totalOf,
} from './breakdown.js';

// The usage breakdown by flight (spend.service.ts's byFlight): one GROUP BY
// over provider_calls by leg and purpose, then one query naming the legs
// that made the cut.

/** A leg as the breakdown names it. */
interface FlightName {
  /** The API's id: DAL939-KLAX-2026-11-28. */
  flightId: string | null;
  /** DL 939: the airline's IATA code (else its ICAO) and the number. */
  name: string;
  /** IATA, else ICAO. */
  origin: string | null;
  /** Where it's scheduled to land: IATA, else ICAO; null with no state yet. */
  destination: string | null;
}

export interface FlightSpend extends FlightName {
  /** The row of the calls tied to no flight. */
  noFlight: boolean;
  calls: number;
  spentUsd: number;
  purposes: PurposeSpend[];
}

const NO_FLIGHT: FlightName = {
  flightId: null,
  name: NO_FLIGHT_LABEL,
  origin: null,
  destination: null,
};
const REMOVED: FlightName = { ...NO_FLIGHT, name: REMOVED_FLIGHTS_LABEL };

/**
 * Calls and spend per flight since an instant, most spent first, at most
 * `limit` rows: the calls tied to no flight are one row (noFlight), and the
 * calls of every flight since removed another (flightId null too), so a
 * row is told by its flightId, else by noFlight. The legs are named first
 * (one query for the month's), as a removed one's calls join that row.
 */
export async function spendByFlight(
  database: Database,
  calls: { dataSource: DataSource; provider: ProviderName; since: Date },
  limit: number,
): Promise<FlightSpend[]> {
  const rows = await sourced(database.db, calls.dataSource)
    .select({
      legId: providerCalls.legId,
      purpose: providerCalls.purpose,
      calls: count(),
      spent: sum(providerCalls.costUsd).mapWith(Number),
    })
    .from(providerCalls)
    .where(
      and(eq(providerCalls.provider, calls.provider), gte(providerCalls.calledAt, calls.since)),
    )
    .groupBy(providerCalls.legId, providerCalls.purpose);
  const names = await flightNames(database, calls.dataSource, [
    ...new Set(rows.flatMap((row) => row.legId ?? [])),
  ]);
  return [...byFlightOf(rows, names)]
    .map(([key, { flight, noFlight, spent }]) => {
      const purposes = [...spent.values()];
      return {
        key,
        ...flight,
        noFlight,
        ...totalOf(purposes),
        purposes: purposes.toSorted(bySpend((purpose) => purpose.purpose)),
      };
    })
    .toSorted(bySpend((row) => row.key))
    .slice(0, limit)
    .map(({ key: _key, ...row }) => row);
}

/** The calls per leg and purpose, grouped by flight: no flight, a named leg, or removed (all one). */
function byFlightOf(
  rows: { legId: string | null; purpose: string; calls: number; spent: number }[],
  names: Map<string, FlightName>,
) {
  const groups = new Map<
    string,
    { flight: FlightName; noFlight: boolean; spent: Map<string, PurposeSpend> }
  >();
  for (const row of rows) {
    const named = row.legId === null ? undefined : names.get(row.legId);
    const key = row.legId === null ? 'none' : named === undefined ? 'removed' : `leg:${row.legId}`;
    const group = groups.get(key) ?? {
      flight: row.legId === null ? NO_FLIGHT : (named ?? REMOVED),
      noFlight: row.legId === null,
      spent: new Map<string, PurposeSpend>(),
    };
    const seen = group.spent.get(row.purpose);
    group.spent.set(
      row.purpose,
      purposeSpend(row.purpose, (seen?.calls ?? 0) + row.calls, (seen?.spentUsd ?? 0) + row.spent),
    );
    groups.set(key, group);
  }
  return groups;
}

/** The named legs of a data source, by id, in one query; a leg since removed isn't there. */
export async function flightNames(
  database: Database,
  dataSource: DataSource,
  legIds: string[],
): Promise<Map<string, FlightName>> {
  const found = new Map<string, FlightName>();
  if (legIds.length === 0) {
    return found;
  }
  const origin = alias(airports, 'origin');
  const destination = alias(airports, 'destination');
  const rows = await sourced(database.db, dataSource)
    .select({
      id: flightLegs.id,
      airlineIcao: flightLegs.operatingAirlineIcao,
      airlineIata: airlines.iata,
      flightNumber: flightLegs.flightNumber,
      originIcao: flightLegs.originIcao,
      originIata: origin.iata,
      localDepartureDate: flightLegs.localDepartureDate,
      destinationIcao: flightState.plannedDestIcao,
      destinationIata: destination.iata,
    })
    .from(flightLegs)
    .innerJoin(airlines, eq(airlines.icao, flightLegs.operatingAirlineIcao))
    .innerJoin(origin, eq(origin.icao, flightLegs.originIcao))
    .leftJoin(flightState, eq(flightState.legId, flightLegs.id))
    .leftJoin(destination, eq(destination.icao, flightState.plannedDestIcao))
    .where(inArray(flightLegs.id, legIds));
  for (const row of rows) {
    found.set(row.id, {
      flightId: flightId({
        airlineIcao: row.airlineIcao,
        flightNumber: row.flightNumber,
        originIcao: row.originIcao,
        localDepartureDate: row.localDepartureDate,
      }),
      name: `${row.airlineIata ?? row.airlineIcao} ${row.flightNumber}`,
      origin: row.originIata ?? row.originIcao,
      destination: row.destinationIata ?? row.destinationIcao,
    });
  }
  return found;
}
