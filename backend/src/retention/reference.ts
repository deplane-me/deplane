import { and, eq, isNotNull, lt } from 'drizzle-orm';

import { LIVE } from '../data-source.js';
import type { AirlineInfo, AirportInfo } from '../providers/provider.js';
import { airlines, airports } from '../reference/reference.table.js';
import { seedAirlines, seedAirports } from '../reference/seed.js';
import { flightLegs, flightState, sourced, tracking } from '../sourced/gate.js';
import type { Counts, Writer } from './batch.js';
import { zoneAt } from './rules.js';

// Airports and airlines filled in from FlightAware (source `aeroapi`), last
// received before `before`: one the bundled data has is rewritten from it
// (and stays, as bundled); one a tracked flight still needs is asked of
// FlightAware again, when the sweep may (a new receipt); any other is
// reduced to its codes (source `expired`), an airport keeping a time zone
// worked out from its coordinates, so its flights' times still read
// locally. Rows aren't deleted: flights point at them.
// docs/flightaware-data.md, "Reference data".

/** Asks FlightAware again for one a tracked flight needs; null when it can't. */
export interface Refresh {
  airport: (icao: string) => Promise<AirportInfo | null>;
  airline: (icao: string) => Promise<AirlineInfo | null>;
}

interface Expiry {
  before: Date;
  now: Date;
  refresh?: Refresh;
}

/** The airports and airlines that the flights still being tracked (polled) point at. */
async function stillNeeded(db: Writer): Promise<{ airports: Set<string>; airlines: Set<string> }> {
  const rows = await sourced(db, LIVE)
    .select({
      origin: flightLegs.originIcao,
      airline: flightLegs.operatingAirlineIcao,
      planned: flightState.plannedDestIcao,
      actual: flightState.actualDestIcao,
    })
    .from(tracking)
    .innerJoin(flightLegs, eq(flightLegs.id, tracking.legId))
    .leftJoin(flightState, eq(flightState.legId, tracking.legId))
    .where(isNotNull(tracking.nextPollAt));
  return {
    airports: new Set(
      rows.flatMap((row) => [row.origin, row.planned, row.actual]).filter((icao) => icao !== null),
    ),
    airlines: new Set(rows.map((row) => row.airline)),
  };
}

type Outcome = 'Bundled' | 'Refreshed' | 'Expired';

async function expireAirports(db: Writer, options: Expiry, needed: Set<string>) {
  const counts = { airportsBundled: 0, airportsRefreshed: 0, airportsExpired: 0 };
  const old = await db
    .select()
    .from(airports)
    .where(and(eq(airports.source, 'aeroapi'), lt(airports.updatedAt, options.before)));
  if (old.length === 0) {
    return counts;
  }
  const seeded = new Map(seedAirports().map((row) => [row.icao, row]));
  const write = async (icao: string, values: Partial<typeof airports.$inferInsert>) => {
    await db
      .update(airports)
      .set({ ...values, updatedAt: options.now })
      .where(eq(airports.icao, icao));
  };
  for (const row of old) {
    const bundled = seeded.get(row.icao);
    const fresh =
      bundled === undefined && needed.has(row.icao)
        ? await options.refresh?.airport(row.icao)
        : null;
    let outcome: Outcome = 'Expired';
    if (bundled !== undefined) {
      await write(row.icao, bundled);
      outcome = 'Bundled';
    } else if (fresh?.icao === row.icao) {
      await write(row.icao, { ...fresh, source: 'aeroapi' });
      outcome = 'Refreshed';
    } else {
      await write(row.icao, {
        name: row.icao,
        city: null,
        countryCode: null,
        latitude: null,
        longitude: null,
        timeZone: zoneAt(row.latitude, row.longitude) ?? row.timeZone,
        source: 'expired',
      });
    }
    counts[`airports${outcome}`] += 1;
  }
  return counts;
}

async function expireAirlines(db: Writer, options: Expiry, needed: Set<string>) {
  const counts = { airlinesBundled: 0, airlinesRefreshed: 0, airlinesExpired: 0 };
  const old = await db
    .select()
    .from(airlines)
    .where(and(eq(airlines.source, 'aeroapi'), lt(airlines.updatedAt, options.before)));
  if (old.length === 0) {
    return counts;
  }
  const seeded = new Map(seedAirlines().map((row) => [row.icao, row]));
  const write = async (icao: string, values: Partial<typeof airlines.$inferInsert>) => {
    await db
      .update(airlines)
      .set({ ...values, updatedAt: options.now })
      .where(eq(airlines.icao, icao));
  };
  for (const row of old) {
    const bundled = seeded.get(row.icao);
    const fresh =
      bundled === undefined && needed.has(row.icao)
        ? await options.refresh?.airline(row.icao)
        : null;
    let outcome: Outcome = 'Expired';
    if (bundled !== undefined) {
      await write(row.icao, bundled);
      outcome = 'Bundled';
    } else if (fresh?.icao === row.icao) {
      await write(row.icao, { ...fresh, source: 'aeroapi' });
      outcome = 'Refreshed';
    } else {
      await write(row.icao, {
        name: row.icao,
        country: null,
        callsign: null,
        alliance: null,
        phone: null,
        website: null,
        source: 'expired',
      });
    }
    counts[`airlines${outcome}`] += 1;
  }
  return counts;
}

/** Each airport and airline from FlightAware past its time: rewritten, refreshed or reduced, counted. */
export async function expireReference(db: Writer, options: Expiry): Promise<Counts> {
  const needed = await stillNeeded(db);
  return {
    ...(await expireAirports(db, options, needed.airports)),
    ...(await expireAirlines(db, options, needed.airlines)),
  };
}
