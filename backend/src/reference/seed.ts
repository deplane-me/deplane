import { readFileSync } from 'node:fs';

import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { count } from 'drizzle-orm';
import { z } from 'zod';

import { Database } from '../core/database/index.js';
import { airlines, airports } from './reference.table.js';

// The airports and airlines tables start from data/ (built by
// scripts/build-reference.ts): seeded when the app starts, once the
// migrations have run, if the tables hold fewer rows than the files. Rows
// already there (lazily filled, or seeded before) are left as they are.

const AirportRow = z.tuple([
  z.string(),
  z.string().nullable(),
  z.string().nullable(),
  z.string(),
  z.string().nullable(),
  z.string().nullable(),
  z.number(),
  z.number(),
  z.string(),
]);
const AirportsFile = z.object({ rows: z.array(AirportRow) });
const AirlinesFile = z.array(
  z.object({
    icao: z.string(),
    iata: z.string().nullable(),
    name: z.string(),
    country: z.string().nullable(),
  }),
);

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`data/${name}`, import.meta.url), 'utf8'));

/** The bundled airports, as rows (the retention job rewrites a provider's from these too: retention/reference.ts). */
export function seedAirports() {
  return AirportsFile.parse(read('airports.json')).rows.map(
    ([icao, iata, lid, name, city, countryCode, latitude, longitude, timeZone]) => ({
      icao,
      iata,
      lid,
      name,
      city,
      countryCode,
      latitude,
      longitude,
      timeZone,
      source: 'ourairports',
    }),
  );
}

/** The bundled airlines, as rows. */
export function seedAirlines() {
  return AirlinesFile.parse(read('airlines.json')).map((airline) => ({
    ...airline,
    source: 'bundled',
  }));
}

const BATCH = 1000;

@Injectable()
export class ReferenceSeed implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReferenceSeed.name);

  constructor(private readonly database: Database) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.database.configured) {
      return;
    }
    await this.seed();
  }

  async seed(): Promise<void> {
    const db = this.database.db;
    const [airportCount] = await db.select({ n: count() }).from(airports);
    const airportRows = seedAirports();
    if ((airportCount?.n ?? 0) < airportRows.length) {
      for (let start = 0; start < airportRows.length; start += BATCH) {
        await db
          .insert(airports)
          .values(airportRows.slice(start, start + BATCH))
          .onConflictDoNothing();
      }
      this.logger.log(`Seeded ${airportRows.length} airports`);
    }
    const [airlineCount] = await db.select({ n: count() }).from(airlines);
    const airlineRows = seedAirlines();
    if ((airlineCount?.n ?? 0) < airlineRows.length) {
      await db.insert(airlines).values(airlineRows).onConflictDoNothing();
      this.logger.log(`Seeded ${airlineRows.length} airlines`);
    }
  }
}
