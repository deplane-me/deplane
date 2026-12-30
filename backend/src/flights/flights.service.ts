import { Injectable } from '@nestjs/common';

import { badInput, notFound } from '../errors.js';
import { LiveActivityStarter } from '../push/starter.service.js';
import { keyOf } from './flight-id.js';
import { FlightFollowUps } from './follow-ups.service.js';
import { IngestService } from './ingest.service.js';
import { PlacementService } from './placement.service.js';
import { SaveService } from './save.service.js';
import { SearchService } from './search.service.js';
import { type DataSource, type FlightRecord, FlightStore } from './store.js';

/** One flight by its id, in a data source: reading it, saving it, taking it off. */
@Injectable()
export class FlightsService {
  constructor(
    private readonly placement: PlacementService,
    private readonly ingestion: IngestService,
    private readonly store: FlightStore,
    private readonly search: SearchService,
    private readonly saves: SaveService,
    private readonly starter: LiveActivityStarter,
    private readonly followUps: FlightFollowUps,
  ) {}

  /**
   * Stored, else a stored search result: never asked for (the poller and
   * searches are what ask). Either, when it's only the timetable on a day the
   * provider has live data for (a route search's, say), takes the live record
   * from a search by number stored lately, if there is one.
   */
  async flight(dataSource: DataSource, id: string): Promise<FlightRecord | null> {
    const key = keyOf(id);
    const legId = await this.placement.legFor(dataSource, key);
    if (legId !== undefined) {
      const stored = await this.store.record(dataSource, legId);
      if (stored !== undefined && this.search.wantsLive(dataSource, stored)) {
        return this.liveFromSearch(stored, legId);
      }
      return stored ?? null;
    }
    const cached = await this.search.cached(dataSource, id);
    if (cached !== undefined) {
      return this.search.wantsLive(dataSource, cached)
        ? this.search.opened(dataSource, cached)
        : cached;
    }
    const found = await this.search.number(dataSource, key, 'stored');
    return found.find((record) => record.id === id) ?? null;
  }

  /**
   * Saves a flight for a user (a search result's, from the cache if it's
   * there) and starts tracking it. `seededOn`: saved by the user's preview
   * seed that day, not the user (preview-seed.service.ts).
   */
  async add(
    dataSource: DataSource,
    userId: string,
    id: string,
    seededOn: string | null = null,
  ): Promise<FlightRecord> {
    const key = keyOf(id);
    const stored = await this.placement.legFor(dataSource, key);
    // Refused before anything is looked up: finding the flight may cost money.
    await this.saves.check(dataSource, userId, id, stored);
    const legId =
      stored ??
      (await this.ingestion.ingest(await this.search.placedFor(dataSource, id, key), {
        source: 'add',
        create: true,
      }));
    const record = legId === undefined ? undefined : await this.store.record(dataSource, legId);
    if (legId === undefined || record === undefined) {
      throw notFound(`There’s no flight ${id}.`);
    }
    await this.saves.save(dataSource, userId, legId, seededOn);
    // Whether to look up the terminals its number usually uses, and its
    // airports' layouts, now rather than at its first poll, which may be days
    // away (follow-ups.service.ts).
    await this.followUps.after(
      (await this.store.record(dataSource, legId)) ?? record,
      this.followUps.now(dataSource),
    );
    // Saved inside the Live Activity start window: started now, not on the next minute's job.
    await this.starter.startDue({ dataSource, legIds: [legId] });
    // As a query for it would answer now (which looks a timetable entry up).
    return (await this.flight(dataSource, id)) ?? record;
  }

  /** A stored leg that's only the timetable, with the live record a stored search by number has, if any. */
  private async liveFromSearch(stored: FlightRecord, legId: string): Promise<FlightRecord> {
    const found = await this.search.lookUp(stored.dataSource, stored.id, stored, 'stored');
    if (found === undefined || found.placed.observed.observation.kind !== 'live') {
      return stored;
    }
    await this.ingestion.ingest(found.placed, { source: 'search', create: false });
    if (stored.saved) {
      await this.saves.replan(stored.dataSource, legId);
    }
    return (await this.store.record(stored.dataSource, legId)) ?? stored;
  }

  /**
   * Moves a saved flight between the user's own and those they track for a
   * friend (setFlightForFriend); BAD_INPUT when they haven't saved it.
   */
  async markForFriend(
    dataSource: DataSource,
    userId: string,
    id: string,
    mark: { forFriend: boolean; friendName: string | null },
  ): Promise<FlightRecord> {
    const legId = await this.placement.legFor(dataSource, keyOf(id));
    if (legId === undefined || !(await this.saves.markForFriend(dataSource, userId, legId, mark))) {
      throw badInput('Save the flight first.');
    }
    if (!mark.forFriend) {
      // One's own again: in the start window, its Live Activity starts now.
      await this.starter.startDue({ dataSource, legIds: [legId] });
    }
    const record = await this.flight(dataSource, id);
    if (record === null) {
      throw notFound(`There’s no flight ${id}.`);
    }
    return record;
  }

  /** Takes a user's flight off; true if they had it saved. */
  async remove(dataSource: DataSource, userId: string, id: string): Promise<boolean> {
    const legId = await this.placement.legFor(dataSource, keyOf(id));
    return legId === undefined ? false : this.saves.remove(dataSource, userId, legId);
  }
}
