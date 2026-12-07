import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { type Observed, ObservationSchema, toJson } from '../providers/observation.js';
import { searchCache, sourced, sweepSearchCache } from '../sourced/gate.js';
import { minutes } from '../time.js';
import { POLL_SCHEDULE, type PollSchedule } from './poll-schedule.js';

const Entry = z.object({ observation: ObservationSchema, raw: z.unknown() });
const Entries = z.array(Entry);

export interface Cached {
  items: Observed[];
  fetchedAt: Date;
  /** Fetched for this asking, not read from the cache. */
  fresh: boolean;
}

/**
 * Search results for a while, in Postgres (so every pod shares them): the
 * same search again within the schedule's window (searchCacheFor, 6 hours)
 * costs nothing, however soon the day. A saved flight's own state is kept
 * current by its polls, not by searching. Each data source has its own: a key is
 * only ever read in the data source that wrote it.
 */
@Injectable()
export class SearchCache {
  // A search already on its way, by data source and key: a second asking waits for it.
  private readonly inFlight = new Map<string, Promise<Observed[]>>();

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /** How long a search's answer is kept. */
  get ttl(): number {
    return minutes(this.schedule.searchCacheFor);
  }

  async get(dataSource: DataSource, key: string): Promise<Cached | undefined> {
    const [row] = await sourced(this.database.db, dataSource)
      .select()
      .from(searchCache)
      .where(eq(searchCache.key, key));
    if (row === undefined || row.expiresAt <= this.clock.at(dataSource)) {
      return undefined;
    }
    const parsed = Entries.safeParse(row.value);
    return parsed.success
      ? { items: parsed.data, fetchedAt: row.fetchedAt, fresh: false }
      : undefined;
  }

  /** The data source's unexpired answers under these keys, by key, in one query. */
  async getMany(dataSource: DataSource, keys: string[]): Promise<Map<string, Cached>> {
    const found = new Map<string, Cached>();
    if (keys.length === 0) {
      return found;
    }
    const rows = await sourced(this.database.db, dataSource)
      .select()
      .from(searchCache)
      .where(inArray(searchCache.key, keys));
    const now = this.clock.at(dataSource);
    for (const row of rows) {
      const parsed = Entries.safeParse(row.value);
      if (row.expiresAt > now && parsed.success) {
        found.set(row.key, { items: parsed.data, fetchedAt: row.fetchedAt, fresh: false });
      }
    }
    return found;
  }

  async put(dataSource: DataSource, key: string, items: Observed[], ttlMs: number): Promise<void> {
    const now = this.clock.at(dataSource);
    const value = items.map((item) => ({ observation: toJson(item.observation), raw: item.raw }));
    const expiresAt = new Date(now.getTime() + ttlMs);
    await sourced(this.database.db, dataSource)
      .insert(searchCache)
      .values({ key, value, fetchedAt: now, expiresAt })
      .onConflictDoUpdate({
        target: [searchCache.dataSource, searchCache.key],
        set: { value, fetchedAt: now, expiresAt },
      });
  }

  /** The data source's cached answer under `key`, or `fetch`'s (stored for `ttlMs`). */
  async through(
    dataSource: DataSource,
    key: string,
    ttlMs: number,
    fetch: () => Promise<Observed[]>,
  ): Promise<Cached> {
    const cached = await this.get(dataSource, key);
    if (cached !== undefined) {
      return cached;
    }
    const flight = `${dataSource}\u0000${key}`;
    let pending = this.inFlight.get(flight);
    if (pending === undefined) {
      pending = this.fetchAndPut(dataSource, key, ttlMs, fetch);
      this.inFlight.set(flight, pending);
    }
    return { items: await pending, fetchedAt: this.clock.at(dataSource), fresh: true };
  }

  private async fetchAndPut(
    dataSource: DataSource,
    key: string,
    ttlMs: number,
    fetch: () => Promise<Observed[]>,
  ): Promise<Observed[]> {
    try {
      const items = await fetch();
      await this.put(dataSource, key, items, ttlMs);
      return items;
    } finally {
      this.inFlight.delete(`${dataSource}\u0000${key}`);
    }
  }

  /** Drops what has expired, in every data source: each on its own time. */
  async sweep(): Promise<void> {
    const db = this.database.db;
    const ownTime = this.clock.ownTimeDataSources();
    await sweepSearchCache(db, this.clock.now(), ownTime);
    for (const dataSource of ownTime) {
      await sourced(db, dataSource)
        .delete(searchCache)
        .where(lt(searchCache.expiresAt, this.clock.at(dataSource)));
    }
  }
}
