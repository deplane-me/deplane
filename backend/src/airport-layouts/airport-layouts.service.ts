import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, inArray } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import { type LayoutJobs, scheduleLayoutRefresh } from '../jobs/jobs.js';
import { airportLayouts } from './airport-layouts.table.js';
import { LAYOUT_AIRPORTS, REFRESH_AFTER_DAYS } from './airports.js';
import { type Fetcher, fetchLayout } from './fetch-layout.js';

const DAY = 24 * 60 * 60 * 1000;
/** How long a pod answers from the layout it last read before reading it again (another pod may have fetched it). */
const KEEP_MS = 5 * 60 * 1000;
/** How far apart the due airports' fetches are queued (a busy airport takes Overpass a minute or so). */
export const FETCH_SPACING_MS = 3 * 60 * 1000;

/** How the layouts reach Overpass: guard.ts's overpassFetch, or a test's stand-in (test/support/app-module.ts). */
export const OVERPASS_FETCH = Symbol('OVERPASS_FETCH');

/** An airport's stored layout. */
export type StoredLayout = typeof airportLayouts.$inferSelect;

/**
 * The airports' layouts from OpenStreetMap (docs/airport-layouts.md): each
 * airport in LAYOUT_AIRPORTS fetched by its own job (`refresh-airport-layout`,
 * jobs.ts) when it has none or it's 30 days old, checked when a worker starts
 * and daily; one Overpass request each, normalized (normalize.ts) and kept in
 * airport_layouts. A failed fetch keeps the old layout, and the job tries
 * again. A read only ever reads the table, and keeps what it read for 5
 * minutes: a layout is large and changes monthly. AIRPORT_LAYOUTS=off: no
 * fetch, no layouts.
 */
@Injectable()
export class AirportLayouts implements LayoutJobs {
  private readonly logger = new Logger('AirportLayouts');
  readonly enabled: boolean;
  private readonly url: string;
  private readonly kept = new Map<string, { at: number; row: Promise<StoredLayout | null> }>();

  constructor(
    config: ConfigService<Env, true>,
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(OVERPASS_FETCH) private readonly fetcher: Fetcher,
  ) {
    this.enabled = config.get('AIRPORT_LAYOUTS', { infer: true }) === 'on';
    this.url = config.get('OVERPASS_URL', { infer: true });
  }

  /** A job for each airport whose layout is missing or 30 days old; the airports. */
  async scheduleDue(): Promise<string[]> {
    if (!this.enabled) {
      return [];
    }
    const now = this.clock.now();
    const stored = await this.database.db
      .select({ icao: airportLayouts.icao, fetchedAt: airportLayouts.fetchedAt })
      .from(airportLayouts)
      .where(inArray(airportLayouts.icao, [...LAYOUT_AIRPORTS]));
    const due = LAYOUT_AIRPORTS.filter((icao) => {
      const fetchedAt = stored.find((row) => row.icao === icao)?.fetchedAt;
      return (
        fetchedAt === undefined || now.getTime() - fetchedAt.getTime() >= REFRESH_AFTER_DAYS * DAY
      );
    });
    // A few minutes apart, one at a time (their queue): Overpass is shared.
    for (const [index, icao] of due.entries()) {
      const at = new Date(now.getTime() + index * FETCH_SPACING_MS);
      await scheduleLayoutRefresh(this.database.db, icao, at);
    }
    return due;
  }

  /** The job: the airport's layout fetched and stored. Throws when the fetch fails (the job tries again; the old one stays). */
  async refresh(icao: string): Promise<boolean> {
    if (!this.enabled || !LAYOUT_AIRPORTS.includes(icao)) {
      return false;
    }
    const { layout, dataAsOf } = await fetchLayout(this.fetcher, this.url, icao);
    const row: StoredLayout = { icao, layout, dataAsOf, fetchedAt: this.clock.now() };
    await this.database.db
      .insert(airportLayouts)
      .values(row)
      .onConflictDoUpdate({
        target: airportLayouts.icao,
        set: { layout, dataAsOf, fetchedAt: row.fetchedAt },
      });
    this.kept.set(icao, { at: this.clock.now().getTime(), row: Promise.resolve(row) });
    this.logger.log(
      `${icao}'s layout fetched: ${String(layout.terminals.length)} terminal outline(s), ${String(layout.gates.length)} gate(s)`,
    );
    return true;
  }

  /** An airport's stored layout (the API's), or null: none, not in the list, or AIRPORT_LAYOUTS=off. */
  layout(icao: string): Promise<StoredLayout | null> {
    if (!this.enabled || !LAYOUT_AIRPORTS.includes(icao)) {
      return Promise.resolve(null);
    }
    const now = this.clock.now().getTime();
    const kept = this.kept.get(icao);
    if (kept !== undefined && now - kept.at < KEEP_MS) {
      return kept.row;
    }
    const row = this.read(icao).catch((error: unknown) => {
      // A failed read isn't kept: the next asks again.
      this.kept.delete(icao);
      throw error;
    });
    this.kept.set(icao, { at: now, row });
    return row;
  }

  private async read(icao: string): Promise<StoredLayout | null> {
    const [row] = await this.database.db
      .select()
      .from(airportLayouts)
      .where(eq(airportLayouts.icao, icao));
    return row ?? null;
  }
}
