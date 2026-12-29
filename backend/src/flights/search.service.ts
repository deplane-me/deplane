import { Inject, Injectable } from '@nestjs/common';

import { badInput, isProviderRefusal, notFound } from '../errors.js';
import { PROVIDERS, type Providers, type DataSource } from '../providers/provider.js';
import { ReferenceService } from '../reference/reference.service.js';
import { isLocalDate } from '../time.js';
import { normalizeFlightNumber } from './flight-id.js';
import { IngestService } from './ingest.service.js';
import { type Placed, PlacementService } from './placement.service.js';
import { type Cached, SearchCache } from './search-cache.js';
import { bySchedule, type FlightRecord, FlightStore, fromPlaced } from './store.js';

const checkDate = (on: string) => {
  if (!isLocalDate(on)) {
    throw badInput(`“${on}” isn’t a date: give it as YYYY-MM-DD.`);
  }
};

/** Whether the provider may be asked (a search, a save), or only what's stored (a read). */
type Asking = 'fetch' | 'stored';

/** A number on a local departure date: what a search by number asks for. */
type NumberKey = Pick<Placed['key'], 'airlineIcao' | 'flightNumber' | 'localDepartureDate'>;

/** Search results, with any stored record for the same flight in its place, once each, soonest first. */
function merge(found: FlightRecord[], stored: FlightRecord[]): FlightRecord[] {
  const byId = new Map(found.map((record) => [record.id, record]));
  for (const record of stored) {
    byId.set(record.id, record);
  }
  return [...byId.values()].toSorted(bySchedule);
}

/**
 * Searching, through the cache (search-cache.ts): the same search again
 * within 6 hours costs nothing. Results are never stored as legs; a flight
 * already stored (saved, or another's inbound) is shown as its stored
 * record, updated with what a fresh search found. All in one data source: its
 * provider, its cache, its legs.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly reference: ReferenceService,
    private readonly placement: PlacementService,
    private readonly ingestion: IngestService,
    private readonly store: FlightStore,
    private readonly cache: SearchCache,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  async byNumber(
    dataSource: DataSource,
    airline: string,
    number: string,
    on: string,
  ): Promise<FlightRecord[]> {
    const flightNumber = normalizeFlightNumber(number);
    if (flightNumber === undefined) {
      throw badInput(`“${number}” isn’t a flight number.`);
    }
    checkDate(on);
    const icaos = await this.reference.airlinesFor(airline, dataSource);
    let found: FlightRecord[] = [];
    // An IATA code can be several airlines': the first with flights wins.
    for (const icao of icaos) {
      found = await this.number(dataSource, {
        airlineIcao: icao,
        flightNumber,
        localDepartureDate: on,
      });
      if (found.length > 0) {
        break;
      }
    }
    // What's stored under the number, codeshares included, counts too.
    const stored = await this.store.records(
      dataSource,
      await this.store.legsByDesignator(dataSource, icaos, flightNumber, on),
    );
    return merge(found, stored);
  }

  /**
   * One airline's number on a day, operated or sold under it. Only `stored`:
   * what an identical search stored, empty when there's none.
   */
  async number(
    dataSource: DataSource,
    key: NumberKey,
    asking: Asking = 'fetch',
  ): Promise<FlightRecord[]> {
    const results = await this.numberResults(dataSource, key, asking);
    const records = results === undefined ? [] : await this.toRecords(dataSource, results);
    return records.filter((record) => record.localDepartureDate === key.localDepartureDate);
  }

  /** A search by number, stored a while; only `stored`, undefined when it isn't. */
  private numberResults(
    dataSource: DataSource,
    { airlineIcao, flightNumber, localDepartureDate: on }: NumberKey,
    asking: Asking,
  ): Promise<Cached | undefined> {
    const key = `number:${airlineIcao}:${flightNumber}:${on}`;
    if (asking === 'stored') {
      return this.cache.get(dataSource, key);
    }
    return this.cache.through(dataSource, key, this.cache.ttl, () =>
      this.providers.for(dataSource).byNumber(airlineIcao, flightNumber, on, { purpose: 'search' }),
    );
  }

  async byRoute(
    dataSource: DataSource,
    origin: string,
    destination: string | null,
    on: string,
  ): Promise<FlightRecord[]> {
    checkDate(on);
    const from = await this.reference.airportFor(origin);
    const to = destination === null ? null : await this.reference.airportFor(destination);
    const results = await this.cache.through(
      dataSource,
      `route:${from.icao}:${to?.icao ?? '*'}:${on}`,
      this.cache.ttl,
      () =>
        this.providers.for(dataSource).byRoute(
          {
            originIcao: from.icao,
            destinationIcao: to?.icao ?? null,
            localDate: on,
            timeZone: from.timeZone,
          },
          { purpose: 'search' },
        ),
    );
    const records = await this.toRecords(dataSource, results);
    return records.filter(
      (record) =>
        record.localDepartureDate === on &&
        record.originIcao === from.icao &&
        (to === null || record.destinationIcao === to.icao),
    );
  }

  /**
   * Whether a flight is only a timetable entry on a day the provider has live
   * data for: then opening or saving it looks it up by number (lookUp).
   */
  wantsLive(
    source: DataSource,
    record: Pick<FlightRecord, 'kind' | 'localDepartureDate'>,
  ): boolean {
    const provider = this.providers.for(source);
    return record.kind === 'schedule' && provider.coversLive(record.localDepartureDate);
  }

  /**
   * A flight by its number, as a search by number finds it: through the
   * cache, so asking again soon costs nothing; only `stored`, from the cache
   * alone. Undefined when the answer doesn't have it. The provider refusing
   * (budget, rate limit) throws.
   */
  async lookUp(
    dataSource: DataSource,
    id: string,
    key: NumberKey,
    asking: Asking = 'fetch',
  ): Promise<{ placed: Placed; fetchedAt: Date } | undefined> {
    const results = await this.numberResults(dataSource, key, asking);
    for (const item of results?.items ?? []) {
      const placed = await this.placement.place(dataSource, item);
      if (results !== undefined && placed?.id === id) {
        return { placed, fetchedAt: results.fetchedAt };
      }
    }
    return undefined;
  }

  /**
   * A search result by its id, for saving: from the data source's cache (looked up
   * by number first when that's only the timetable, on a day with live data:
   * wantsLive), else asked for.
   */
  async placedFor(dataSource: DataSource, id: string, key: Placed['key']): Promise<Placed> {
    const cached = (await this.cache.get(dataSource, `flight:${id}`))?.items[0];
    const placed =
      cached === undefined ? undefined : await this.placement.place(dataSource, cached);
    if (placed !== undefined) {
      if (!this.wantsLive(dataSource, { kind: cached?.observation.kind ?? 'live', ...key })) {
        return placed;
      }
      try {
        return (await this.lookUp(dataSource, id, key))?.placed ?? placed;
      } catch (error) {
        if (isProviderRefusal(error)) {
          return placed;
        }
        throw error;
      }
    }
    const results = await this.numberResults(dataSource, key, 'fetch');
    for (const item of results?.items ?? []) {
      const found = await this.placement.place(dataSource, item);
      if (found?.id === id) {
        return found;
      }
    }
    throw notFound(`There’s no flight ${id}.`);
  }

  /** A cached search result by its id, if the data source has one. */
  async cached(dataSource: DataSource, id: string): Promise<FlightRecord | undefined> {
    const cached = await this.cache.get(dataSource, `flight:${id}`);
    const item = cached?.items[0];
    if (cached === undefined || item === undefined) {
      return undefined;
    }
    const placed = await this.placement.place(dataSource, item);
    return placed === undefined ? undefined : fromPlaced(placed, cached.fetchedAt);
  }

  /** Keeps a search result by its id a while, for opening and saving it. */
  private keep(dataSource: DataSource, placed: Placed): Promise<void> {
    return this.cache.put(dataSource, `flight:${placed.id}`, [placed.observed], this.cache.ttl);
  }

  /**
   * A cached timetable-only result opened (wantsLive): its live record, when
   * a search by number stored lately has it (kept under its id then), else
   * the timetable entry. Opening asks nothing: saving it looks it up.
   */
  async opened(dataSource: DataSource, record: FlightRecord): Promise<FlightRecord> {
    const found = await this.lookUp(dataSource, record.id, record, 'stored');
    if (found === undefined || found.placed.observed.observation.kind !== 'live') {
      return record;
    }
    await this.keep(dataSource, found.placed);
    return fromPlaced(found.placed, found.fetchedAt);
  }

  private async toRecords(dataSource: DataSource, results: Cached): Promise<FlightRecord[]> {
    const records: FlightRecord[] = [];
    const placedItems: Placed[] = [];
    for (const item of results.items) {
      const placed = await this.placement.place(dataSource, item);
      if (placed !== undefined) {
        placedItems.push(placed);
      }
    }
    // What's kept by id already: a timetable entry doesn't replace live data.
    const known = await this.cache.getMany(
      dataSource,
      placedItems.flatMap((placed) =>
        placed.observed.observation.kind === 'schedule' ? [`flight:${placed.id}`] : [],
      ),
    );
    for (const placed of placedItems) {
      const legId = await this.placement.legFor(dataSource, placed.key);
      const stored =
        legId === undefined ? undefined : await this.storedRecord(legId, placed, results);
      if (stored !== undefined) {
        records.push(stored);
        continue;
      }
      const live = await this.knownLive(dataSource, known.get(`flight:${placed.id}`), placed.id);
      if (live !== undefined) {
        records.push(live);
        continue;
      }
      if (results.fresh) {
        await this.keep(dataSource, placed);
      }
      records.push(fromPlaced(placed, results.fetchedAt));
    }
    return merge(records, []);
  }

  /** A kept result's live record, if that's what it is. */
  private async knownLive(
    dataSource: DataSource,
    kept: Cached | undefined,
    id: string,
  ): Promise<FlightRecord | undefined> {
    const item = kept?.items[0];
    if (kept === undefined || item?.observation.kind !== 'live') {
      return undefined;
    }
    const placed = await this.placement.place(dataSource, item);
    return placed?.id === id ? fromPlaced(placed, kept.fetchedAt) : undefined;
  }

  private async storedRecord(legId: string, placed: Placed, results: Cached) {
    if (results.fresh) {
      await this.ingestion.ingest(placed, { source: 'search', create: false });
    }
    return this.store.record(placed.dataSource, legId);
  }
}
