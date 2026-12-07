import { Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { departureOf, type Observed, scheduledDepartureOf } from '../providers/observation.js';
import { ReferenceService } from '../reference/reference.service.js';
import { type Executor, flightLegs, providerRefs, sourced } from '../sourced/gate.js';
import { isTimeZone, localDateOf } from '../time.js';
import { type FlightKey, flightId, parseFlightId } from './flight-id.js';

/** An observation placed: its leg's key and airports, as stored. */
export interface Placed {
  /** The data source it was observed for (src/data-source.ts), and is stored in. */
  dataSource: DataSource;
  observed: Observed;
  key: FlightKey;
  id: string;
  /** Where it's going now. */
  destinationIcao: string;
  /** Where it was going: the same, unless the provider says it was diverted from there. */
  plannedDestinationIcao: string;
}

/**
 * Where an observation belongs: its airports and airline stored (filled in
 * when new), the local date it leaves, so its id; and the stored leg with
 * that id or that provider id in its data source, if there is one. Reads only,
 * besides the reference data.
 */
@Injectable()
export class PlacementService {
  private readonly logger = new Logger(PlacementService.name);

  constructor(
    private readonly database: Database,
    private readonly reference: ReferenceService,
  ) {}

  async place(dataSource: DataSource, observed: Observed): Promise<Placed | undefined> {
    const { observation } = observed;
    // An operator the seed doesn't have is looked up once and kept.
    await this.reference.ensureAirline(
      dataSource,
      observation.airlineIcao,
      observation.airlineIata,
    );
    const originIcao = await this.reference.ensureAirport(dataSource, observation.origin);
    const destinationIcao = await this.reference.ensureAirport(dataSource, observation.destination);
    const planned =
      observation.plannedDestination === null
        ? destinationIcao
        : await this.reference.ensureAirport(dataSource, observation.plannedDestination);
    const departure = scheduledDepartureOf(observation.times) ?? departureOf(observation.times);
    if (originIcao === undefined || destinationIcao === undefined || departure === null) {
      return undefined;
    }
    // The local date is the flight's id: guessed in the wrong zone, it'd be
    // another flight's. With no zone for the origin, it isn't placed.
    const timeZone = (await this.reference.airport(originIcao))?.timeZone;
    if (!isTimeZone(timeZone)) {
      this.logger.warn(
        `Left out ${observation.airlineIcao}${observation.flightNumber}: no time zone for ${originIcao}`,
      );
      return undefined;
    }
    const key: FlightKey = {
      airlineIcao: observation.airlineIcao,
      flightNumber: observation.flightNumber,
      originIcao,
      localDepartureDate: localDateOf(departure, timeZone),
    };
    return {
      dataSource,
      observed,
      key,
      id: flightId(key),
      destinationIcao,
      plannedDestinationIcao: planned ?? destinationIcao,
    };
  }

  /** The data source's stored leg with this key, if there is one. */
  async legFor(dataSource: DataSource, key: FlightKey): Promise<string | undefined> {
    const [row] = await sourced(this.database.db, dataSource)
      .select({ id: flightLegs.id })
      .from(flightLegs)
      .where(
        and(
          eq(flightLegs.operatingAirlineIcao, key.airlineIcao),
          eq(flightLegs.flightNumber, key.flightNumber),
          eq(flightLegs.originIcao, key.originIcao),
          eq(flightLegs.localDepartureDate, key.localDepartureDate),
        ),
      );
    return row?.id;
  }

  /** The data source's stored leg a flight id names, if it's an id and there is one. */
  legForId(dataSource: DataSource, id: string): Promise<string | undefined> {
    const key = parseFlightId(id);
    return key === undefined ? Promise.resolve(key) : this.legFor(dataSource, key);
  }

  /** The data source's leg a provider's id belongs to (in `db`: a transaction under way, say). */
  async legForRef(
    dataSource: DataSource,
    provider: string,
    externalId: string,
    db: Executor = this.database.db,
  ): Promise<string | undefined> {
    const [row] = await sourced(db, dataSource)
      .select({ legId: providerRefs.legId })
      .from(providerRefs)
      .where(and(eq(providerRefs.provider, provider), eq(providerRefs.externalId, externalId)));
    return row?.legId;
  }

  /** The stored leg an observation is about, in its data source: by the provider's id, else by its key. */
  async legOf(placed: Placed): Promise<string | undefined> {
    const { observation } = placed.observed;
    const byRef =
      observation.externalId === null
        ? undefined
        : await this.legForRef(placed.dataSource, observation.provider, observation.externalId);
    return byRef ?? this.legFor(placed.dataSource, placed.key);
  }
}
