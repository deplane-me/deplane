import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, inArray, or } from 'drizzle-orm';

import { Database, type Db } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { badInput } from '../errors.js';
import type { ChangeContext } from '../flights/changes.js';
import type { AirportRef } from '../providers/observation.js';
import { type CallContext, PROVIDERS, type Providers } from '../providers/provider.js';
import { aircraftTypeName } from './aircraft-types.js';
import { airlines, airports } from './reference.table.js';

export type AirportRow = typeof airports.$inferSelect;
export type AirlineRow = typeof airlines.$inferSelect;

const lookup: CallContext = { purpose: 'reference' };

/** An airport or airline from the provider that the retention job reduced to its codes (retention/reference.ts). */
const EXPIRED = 'expired';

/**
 * Airports and airlines by code, and filling in one the seed doesn't have:
 * from the provider, else from what the flight itself said, with
 * INSERT … ON CONFLICT DO NOTHING so two requests filling the same one
 * don't fight. Shared by every data source (src/data-source.ts), but filled in only from
 * the asking data source's provider: a preview request asks the fake, never AeroAPI.
 */
@Injectable()
export class ReferenceService {
  private readonly logger = new Logger(ReferenceService.name);

  constructor(
    private readonly database: Database,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /** An airport by ICAO, IATA or LID code, as typed. */
  async airport(code: string): Promise<AirportRow | undefined> {
    const upper = code.trim().toUpperCase();
    const rows = await this.database.db
      .select()
      .from(airports)
      .where(or(eq(airports.icao, upper), eq(airports.iata, upper), eq(airports.lid, upper)))
      .orderBy(asc(airports.icao));
    // An exact ICAO wins over an alias; then IATA over LID.
    return (
      rows.find((row) => row.icao === upper) ?? rows.find((row) => row.iata === upper) ?? rows.at(0)
    );
  }

  /** The airport for a code typed into a search, or a BAD_INPUT naming it. */
  async airportFor(code: string): Promise<AirportRow> {
    const found = await this.airport(code);
    if (found === undefined) {
      throw badInput(`There’s no airport ${code.trim().toUpperCase()}.`);
    }
    return found;
  }

  airportsByIcao(icaos: readonly string[]): Promise<AirportRow[]> {
    if (icaos.length === 0) {
      return Promise.resolve([]);
    }
    return this.database.db
      .select()
      .from(airports)
      .where(inArray(airports.icao, [...icaos]));
  }

  airlinesByIcao(icaos: readonly string[]): Promise<AirlineRow[]> {
    if (icaos.length === 0) {
      return Promise.resolve([]);
    }
    return this.database.db
      .select()
      .from(airlines)
      .where(inArray(airlines.icao, [...icaos]));
  }

  /**
   * The airlines a typed code may be: one for an ICAO code, any number for
   * an IATA one (not unique), seeded airlines first. Given a data source, an IATA
   * code nobody has stored is asked of its provider once (the seed is only
   * the app's 93 airlines) and kept; without one, reads stay free.
   */
  async airlinesFor(code: string, dataSource?: DataSource): Promise<string[]> {
    const upper = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{2,3}$/u.test(upper)) {
      throw badInput(
        `“${code}” isn’t an airline code: give its two-letter IATA or three-letter ICAO code.`,
      );
    }
    const rows = await this.database.db
      .select()
      .from(airlines)
      .where(upper.length === 3 ? eq(airlines.icao, upper) : eq(airlines.iata, upper));
    if (rows.length > 0) {
      return rows
        .toSorted((a, b) => Number(b.source === 'bundled') - Number(a.source === 'bundled'))
        .map((row) => row.icao);
    }
    // An ICAO code we don't know may still be the provider's: use it as typed.
    if (/^[A-Z]{3}$/u.test(upper)) {
      return [upper];
    }
    const found = dataSource === undefined ? null : await this.airlineByIata(dataSource, upper);
    if (found !== null) {
      return [found];
    }
    throw badInput(`There’s no airline ${upper}.`);
  }

  /** The ICAO code an observed airport is stored under, filling it in when it's new. */
  async ensureAirport(dataSource: DataSource, ref: AirportRef): Promise<string | undefined> {
    for (const code of [ref.icao, ref.iata, ref.lid]) {
      if (code !== null) {
        const found = await this.airport(code);
        if (found !== undefined) {
          if (found.source === EXPIRED) {
            await this.refillAirport(dataSource, found.icao);
          }
          return found.icao;
        }
      }
    }
    const code = ref.icao ?? ref.iata ?? ref.lid;
    if (code === null) {
      return undefined;
    }
    const provider = this.providers.for(dataSource);
    const info = await provider.airport(code, lookup).catch((error: unknown) => {
      this.logger.warn(`Couldn't look up airport ${code}: ${String(error)}`);
      return null;
    });
    if (info === null) {
      return undefined;
    }
    await this.database.db
      .insert(airports)
      .values({ ...info, source: provider.name })
      .onConflictDoNothing();
    return info.icao;
  }

  /**
   * What changes are told with: departure times in the origin's zone, arrival
   * times where it lands (the diversion airport, if any), airports and types
   * by name. `icaos` is origin, planned destination, and the diversion if any.
   */
  async changeContext(
    icaos: string[],
    db: Pick<Db, 'select'> = this.database.db,
  ): Promise<ChangeContext> {
    const rows = await db.select().from(airports).where(inArray(airports.icao, icaos));
    const row = (icao: string | undefined) => rows.find((each) => each.icao === icao);
    const [origin, destination, diversion] = icaos;
    return {
      originTimeZone: row(origin)?.timeZone ?? 'UTC',
      destinationTimeZone: row(diversion ?? destination)?.timeZone ?? 'UTC',
      airportName: (icao) => {
        const airport = row(icao);
        return airport === undefined ? icao : `${airport.city ?? icao} (${airport.iata ?? icao})`;
      },
      aircraftName: (code) => aircraftTypeName(code) ?? code,
    };
  }

  /** The ICAO code the provider gives an IATA one, stored; null when it has none. */
  private async airlineByIata(dataSource: DataSource, iata: string): Promise<string | null> {
    const provider = this.providers.for(dataSource);
    const info = await provider.airline(iata, lookup).catch((error: unknown) => {
      this.logger.warn(`Couldn't look up airline ${iata}: ${String(error)}`);
      return null;
    });
    // The operator asked for by IATA must answer with that IATA and an ICAO.
    if (info === null || info.iata !== iata || !/^[A-Z]{3}$/u.test(info.icao)) {
      return null;
    }
    await this.database.db
      .insert(airlines)
      .values({ ...info, source: provider.name })
      .onConflictDoNothing();
    return info.icao;
  }

  /**
   * An airport the retention job reduced to its codes (source `expired`),
   * filled in again from the provider now that a new flight names it: a new
   * receipt, with its own clock. Left as it is if the provider has nothing.
   */
  private async refillAirport(dataSource: DataSource, icao: string): Promise<void> {
    const provider = this.providers.for(dataSource);
    if (provider.name !== 'aeroapi') {
      // Only FlightAware's own (or the mock's) are worth asking again: never Preview's made-up ones.
      return;
    }
    const info = await provider.airport(icao, lookup).catch((error: unknown) => {
      this.logger.warn(`Couldn't look up airport ${icao}: ${String(error)}`);
      return null;
    });
    if (info === null || info.icao !== icao) {
      return;
    }
    await this.database.db
      .update(airports)
      .set({ ...info, source: provider.name, updatedAt: new Date() })
      .where(and(eq(airports.icao, icao), eq(airports.source, EXPIRED)));
  }

  /** Makes sure an operating airline is stored (flights point at it), and filled in again if it expired. */
  async ensureAirline(dataSource: DataSource, icao: string, iata: string | null): Promise<void> {
    const db = this.database.db;
    const [existing] = await db
      .select({ icao: airlines.icao, source: airlines.source })
      .from(airlines)
      .where(eq(airlines.icao, icao));
    if (existing?.source === EXPIRED) {
      const provider = this.providers.for(dataSource);
      const info =
        provider.name === 'aeroapi' ? await provider.airline(icao, lookup).catch(() => null) : null;
      if (info !== null && info.icao === icao) {
        await db
          .update(airlines)
          .set({ ...info, source: provider.name, updatedAt: new Date() })
          .where(and(eq(airlines.icao, icao), eq(airlines.source, EXPIRED)));
      }
      return;
    }
    if (existing !== undefined) {
      return;
    }
    const provider = this.providers.for(dataSource);
    const info = await provider.airline(icao, lookup).catch((error: unknown) => {
      this.logger.warn(`Couldn't look up airline ${icao}: ${String(error)}`);
      return null;
    });
    await db
      .insert(airlines)
      .values(
        info === null
          ? { icao, iata, name: icao, source: 'observation' }
          : { ...info, icao, source: provider.name },
      )
      .onConflictDoNothing();
  }
}
